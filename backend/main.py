import os
import json
import re
import base64
from io import BytesIO
from typing import Any, Optional

import httpx
import pillow_heif
from PIL import Image, ImageOps, UnidentifiedImageError
from dotenv import load_dotenv
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware

# =========================================================
# Configuration
# =========================================================

load_dotenv()
pillow_heif.register_heif_opener()

API_KEY = os.getenv("OPENROUTER_API_KEY")
MODEL = os.getenv("OPENROUTER_MODEL")
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
ASSETS_API_URL = "https://3dassets.dev/api/v1/assets"
MAX_IMAGE_SIZE = 10 * 1024 * 1024
CLOUDFLARE_ACCOUNT_ID = os.getenv("CLOUDFLARE_ACCOUNT_ID")
CLOUDFLARE_API_TOKEN = os.getenv("CLOUDFLARE_API_TOKEN")
FLUX_MODEL = "@cf/black-forest-labs/flux-1-schnell"
CLOUDFLARE_AI_URL = (
    f"https://api.cloudflare.com/client/v4/accounts/"
    f"{CLOUDFLARE_ACCOUNT_ID}/ai/run/{FLUX_MODEL}"
)

app = FastAPI(title="EduLens API", version="4.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
    "http://localhost:5173",
    "https://edu-lens-sand.vercel.app",
],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# =========================================================
# AI instructions
# =========================================================

SYSTEM_PROMPT = """
You are EduLens, a precise Physics and Engineering tutor.

Identify uploaded objects and explain only the real science relevant to them.

STRICT RULES:
- Never invent facts, laws, measurements, or components.
- Include only laws genuinely relevant to the object.
- If uncertain, clearly state the limitation.
- Follow the requested language exactly.
- Use correct equations and SI units.
- Never infer physical measurements from an image.
- Give at most one short worked example per law.
- Describe only scientifically justified components.

OBJECT RECOGNITION:
- recognition.name and description use the requested language.
- recognition.search_name MUST always be English, 2 to 5 words.
- search_name must describe the actual identified object for 3D asset lookup.
- confidence is high, medium, or low.

PROCEDURAL 3D MODEL:
Analyze the actual object. Return components only when enough information
is visible or reasonably inferable. Never invent hidden mechanisms.
The frontend renders a procedural educational model from scene3d data.

Each component must include:
id, name, function, parent_id, geometry, position, exploded_position,
rotation, material, animation.

Supported geometry:
- box dimensions [width, height, depth]
- sphere dimensions [radius]
- cylinder dimensions [top_radius, bottom_radius, height]
- cone dimensions [radius, height]
- torus dimensions [radius, tube_radius]

Use one coordinate system. Connected parts must align in assembled view.
Exploded positions must be organized and understandable, not random.
Use relative visual dimensions, not invented physical measurements.
Keep the model near the origin. Include up to 8 important components.
Do not claim an exact CAD reconstruction.

Only animate components that actually move.
Supported animation types: rotation, oscillation, none.
For stationary components use:
{"type":"none","axis":"y","speed":0,"amplitude":0}
Never invent movement.

Return ONLY valid JSON, with this exact overall structure:
{
  "recognition": {
    "name": "",
    "search_name": "",
    "description": "",
    "confidence": ""
  },
  "explanation": {
    "overview": "",
    "working_principle": "",
    "energy_transformation": ""
  },
  "laws": [
    {
      "name": "",
      "main_idea": "",
      "equation": "",
      "symbols": [
        {"symbol": "", "meaning": "", "unit": ""}
      ],
      "application_to_object": "",
      "worked_example": ""
    }
  ],
  "scene3d": {
    "model_name": "",
    "components": [
      {
        "id": "",
        "name": "",
        "function": "",
        "parent_id": null,
        "geometry": {"type": "box", "dimensions": [1, 1, 1]},
        "position": [0, 0, 0],
        "exploded_position": [0, 0, 0],
        "rotation": [0, 0, 0],
        "material": {
          "color": "#28b8b0",
          "metalness": 0.4,
          "roughness": 0.35
        },
        "animation": {
          "type": "none",
          "axis": "y",
          "speed": 0,
          "amplitude": 0
        }
      }
    ],
    "animations": [],
    "visualization_notes": ""
  },
  "quiz": {
    "question": "",
    "options": ["", "", ""],
    "correct_answer": "",
    "explanation": ""
  },
  "follow_up_questions": []
}

Additional rules:
- Use no more than 3 scientific laws.
- Quiz must test an important concept.
- Keep explanations brief.
- Use the requested language for learner-facing text, except search_name,
  which must always be English.
- If a reliable procedural model cannot be described, return empty components.
"""

# =========================================================
# AI Technical Sketch Generation
# =========================================================

async def generate_technical_sketch(image_prompt: str) -> Optional[str]:
    if not CLOUDFLARE_ACCOUNT_ID or not CLOUDFLARE_API_TOKEN:
        print("Cloudflare credentials are missing.")
        return None

    prompt = f"""
    Create a clean engineering technical illustration of: {image_prompt}.

    Requirements:
    - White background.
    - Professional turquoise and dark teal technical line art.
    - Clear recognizable shape of the actual device.
    - Orthographic three-quarter technical illustration.
    - Show visible external components with thin callout lines.
    - Clean composition, accurate proportions as far as possible.
    - No decorative elements, no people, no watermark.
    - Educational engineering textbook style.
    """

    headers = {
        "Authorization": f"Bearer {CLOUDFLARE_API_TOKEN}",
        "Content-Type": "application/json",
    }

    payload = {
    "prompt": prompt,
    "steps": 4,
}

    try:
        async with httpx.AsyncClient(timeout=120) as client:
            response = await client.post(
                CLOUDFLARE_AI_URL,
                headers=headers,
                json=payload,
            )

        if response.status_code != 200:
            print("Cloudflare FLUX error:", response.status_code)
            print(response.text[:1000])
            return None

        result = response.json()
        image_data = result.get("result")

        if not image_data:
            print("FLUX returned no image.")
            return None

        return f"data:image/png;base64,{image_data}"

    except Exception as error:
        print("Technical sketch error:", str(error))
        return None
# =========================================================
# JSON extraction
# =========================================================

def extract_json(response_text: Any) -> Optional[dict]:
    if isinstance(response_text, list):
        response_text = "\n".join(
            item.get("text", "")
            for item in response_text
            if isinstance(item, dict)
        )

    if not isinstance(response_text, str):
        return None

    cleaned = re.sub(
        r"<think>.*?</think>", "",
        response_text,
        flags=re.DOTALL | re.IGNORECASE,
    ).strip()
    cleaned = re.sub(
        r"```(?:json)?|```", "",
        cleaned,
        flags=re.IGNORECASE,
    ).strip()

    start = cleaned.find("{")
    if start < 0:
        return None

    depth = 0
    in_string = False
    escaped = False

    for index in range(start, len(cleaned)):
        char = cleaned[index]

        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
            continue

        if char == '"':
            in_string = True
        elif char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                try:
                    value = json.loads(cleaned[start:index + 1])
                    return value if isinstance(value, dict) else None
                except json.JSONDecodeError:
                    return None

    return None


# =========================================================
# 3DAssets.dev helpers and lookup
# =========================================================

def _asset_list(payload: Any) -> list:
    if isinstance(payload, list):
        return payload
    if not isinstance(payload, dict):
        return []

    for key in ("assets", "results", "items", "data"):
        value = payload.get(key)
        if isinstance(value, list):
            return value
        if isinstance(value, dict):
            for nested_key in ("assets", "results", "items"):
                nested = value.get(nested_key)
                if isinstance(nested, list):
                    return nested
    return []


def _asset_details(payload: Any) -> dict:
    if not isinstance(payload, dict):
        return {}
    for key in ("asset", "data", "result"):
        nested = payload.get(key)
        if isinstance(nested, dict):
            return nested
    return payload


async def search_3d_asset(object_name: str) -> Optional[dict]:
    """
    Find a GLB model for the recognized object.
    Returns None when no usable asset is found; the procedural model
    remains available as a fallback.
    """
    if not isinstance(object_name, str) or not object_name.strip():
        return None

    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(15.0),
            follow_redirects=True,
        ) as client:
            response = await client.get(
                ASSETS_API_URL,
                params={
                    "q": object_name.strip(),
                    "sort": "relevance",
                    "limit": 5,
                },
            )

            if response.status_code != 200:
                print("3D asset search HTTP error:", response.status_code)
                return None

            assets = _asset_list(response.json())
            if not assets:
                print("No 3D assets found for:", object_name)
                return None

            for asset in assets:
                if not isinstance(asset, dict):
                    continue

                slug = asset.get("slug")
                if not isinstance(slug, str) or not slug.strip():
                    continue

                detail_response = await client.get(
                    f"{ASSETS_API_URL}/{slug.strip()}"
                )
                if detail_response.status_code != 200:
                    continue

                details = _asset_details(detail_response.json())
                model_url = (
                    details.get("cdnUrl")
                    or details.get("cdn_url")
                    or details.get("modelUrl")
                    or details.get("model_url")
                )

                if not isinstance(model_url, str):
                    continue
                if not model_url.startswith(("https://", "http://")):
                    continue

                file_format = (
                    details.get("format")
                    or details.get("fileFormat")
                    or details.get("file_format")
                    or asset.get("format")
                    or ""
                )
                url_path = model_url.split("?", 1)[0].lower()
                is_glb = (
                    url_path.endswith(".glb")
                    or str(file_format).lower() in ("glb", "model/gltf-binary")
                )
                if not is_glb:
                    continue

                return {
                    "source": "3dassets.dev",
                    "model_url": model_url,
                    "model_name": (
                        details.get("title")
                        or asset.get("title")
                        or object_name
                    ),
                    "slug": slug,
                    "license": (
                        details.get("license")
                        or asset.get("license")
                        or "CC0 1.0"
                    ),
                }

    except httpx.TimeoutException:
        print("3D asset search timed out.")
    except httpx.RequestError as error:
        print("3D asset network error:", str(error))
    except (ValueError, TypeError, KeyError) as error:
        print("3D asset response error:", str(error))
    except Exception as error:
        print("Unexpected 3D asset error:", str(error))

    return None


# =========================================================
# Answer formatting
# =========================================================

def format_answer(data: dict, language: str) -> str:
    if language == "ar":
        labels = {
            "overview": "الفكرة",
            "working": "كيف يعمل؟",
            "energy": "تحول الطاقة",
            "laws": "القوانين العلمية",
            "equation": "المعادلة",
            "application": "علاقتها بالجسم",
            "example": "مثال",
            "quiz": "اختبر فهمك",
        }
    else:
        labels = {
            "overview": "Overview",
            "working": "How it works",
            "energy": "Energy transformation",
            "laws": "Scientific laws",
            "equation": "Equation",
            "application": "Application",
            "example": "Example",
            "quiz": "Quick quiz",
        }

    sections = []
    recognition = data.get("recognition") or {}
    explanation = data.get("explanation") or {}

    if not isinstance(recognition, dict):
        recognition = {}
    if not isinstance(explanation, dict):
        explanation = {}

    name = recognition.get("name", "")
    description = recognition.get("description", "")
    if name:
        sections.append(f"# {name}\n{description}".strip())

    for field, label in (
        ("overview", "overview"),
        ("working_principle", "working"),
        ("energy_transformation", "energy"),
    ):
        value = explanation.get(field)
        if value:
            sections.append(f"**{labels[label]}**\n{value}")

    laws = data.get("laws") or []
    if isinstance(laws, list) and laws:
        law_sections = []
        for law in laws[:3]:
            if not isinstance(law, dict):
                continue

            parts = [law.get("name", "")]
            if law.get("main_idea"):
                parts.append(law["main_idea"])
            if law.get("equation"):
                parts.append(f"{labels['equation']}: {law['equation']}")

            symbols = law.get("symbols") or []
            if isinstance(symbols, list):
                for symbol in symbols:
                    if isinstance(symbol, dict):
                        parts.append(
                            f"{symbol.get('symbol', '')}: "
                            f"{symbol.get('meaning', '')} "
                            f"({symbol.get('unit', '')})"
                        )

            if law.get("application_to_object"):
                parts.append(
                    f"{labels['application']}: {law['application_to_object']}"
                )
            if law.get("worked_example"):
                parts.append(
                    f"{labels['example']}: {law['worked_example']}"
                )

            law_sections.append("\n".join(p for p in parts if p))

        if law_sections:
            sections.append(
                f"**{labels['laws']}**\n\n" + "\n\n".join(law_sections)
            )

    quiz = data.get("quiz") or {}
    if isinstance(quiz, dict) and quiz.get("question"):
        quiz_text = f"**{labels['quiz']}**\n{quiz['question']}"
        options = quiz.get("options") or []
        if isinstance(options, list):
            for index, option in enumerate(options, 1):
                quiz_text += f"\n{index}. {option}"
        sections.append(quiz_text)

    return "\n\n".join(sections)


# =========================================================
# Health check
# =========================================================

@app.get("/")
def home():
    return {"message": "EduLens API is running", "version": "4.0"}


# =========================================================
# Main analysis endpoint
# =========================================================

@app.post("/analyze")
async def analyze(
    question: str = Form(""),
    subject: str = Form("Physics"),
    difficulty: str = Form("Beginner"),
    language: str = Form("en"),
    image: UploadFile = File(None),
):
    if not API_KEY:
        raise HTTPException(500, "OpenRouter API key is missing.")
    if not MODEL:
        raise HTTPException(500, "OpenRouter model is missing.")
    if not question.strip() and image is None:
        raise HTTPException(400, "Please provide an image or question.")
    if difficulty not in ("Beginner", "Intermediate", "Advanced"):
        raise HTTPException(400, "Invalid difficulty level.")
    if language not in ("en", "ar"):
        raise HTTPException(400, "Invalid language.")

    response_language = "Arabic" if language == "ar" else "English"
    user_instruction = f"""
Subject: {subject}
Level: {difficulty}
Response language: {response_language}
User question: {question or "Identify and analyze the uploaded image."}

If an image exists, identify it yourself.
Explain only the most important science.
Keep the answer short and accurate.
Create a relevant procedural 3D description and a short quiz.
recognition.search_name must always be in English.
Return the required JSON only.
"""

    content = [{"type": "text", "text": user_instruction}]

    # Read and convert uploaded image to JPEG.
    if image is not None:
        if not image.content_type or not image.content_type.startswith("image/"):
            raise HTTPException(400, "Please upload a valid image.")

        image_bytes = await image.read()
        if not image_bytes:
            raise HTTPException(400, "The uploaded image is empty.")
        if len(image_bytes) > MAX_IMAGE_SIZE:
            raise HTTPException(413, "Image must be smaller than 10 MB.")

        try:
            with Image.open(BytesIO(image_bytes)) as img:
                normalized = ImageOps.exif_transpose(img).convert("RGB")
                output = BytesIO()
                normalized.save(
                    output,
                    format="JPEG",
                    quality=90,
                    optimize=True,
                )
                image_bytes = output.getvalue()
        except (UnidentifiedImageError, OSError, ValueError):
            raise HTTPException(
                400,
                "Could not read this image. Please try another image.",
            )

        encoded = base64.b64encode(image_bytes).decode("utf-8")
        content.append({
            "type": "image_url",
            "image_url": {"url": f"data:image/jpeg;base64,{encoded}"},
        })

    payload = {
        "model": MODEL,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": content},
        ],
        "temperature": 0.2,
        "max_tokens": 8000,
    }

    headers = {
        "Authorization": f"Bearer {API_KEY}",
        "Content-Type": "application/json",
        "HTTP-Referer": "http://localhost:5173",
        "X-Title": "EduLens",
    }

    try:
        async with httpx.AsyncClient(timeout=180) as client:
            response = await client.post(
                OPENROUTER_URL,
                headers=headers,
                json=payload,
            )

        if response.status_code != 200:
            print("OpenRouter error:", response.status_code, response.text[:1000])
            raise HTTPException(
                502,
                "The AI provider could not complete the request. "
                + response.text[:500],
            )

        provider_result = response.json()
        choices = provider_result.get("choices") or []
        if not choices:
            raise HTTPException(502, "The AI provider returned no response.")

        ai_message = (choices[0].get("message") or {}).get("content", "")
        print("FINISH REASON:", choices[0].get("finish_reason"))
        print("RAW RESPONSE LENGTH:", len(ai_message))

        analysis = extract_json(ai_message)
        if analysis is None:
            print("Invalid AI JSON:", repr(ai_message[-1500:]))
            raise HTTPException(
                502,
                "The AI returned an invalid response. Please try again.",
            )

        recognition = analysis.get("recognition")
        explanation = analysis.get("explanation")
        if not isinstance(recognition, dict):
            raise HTTPException(
                502,
                "The AI response is missing object recognition.",
            )
        if not isinstance(explanation, dict):
            raise HTTPException(
                502,
                "The AI response is missing the explanation.",
            )

        # Keep the original procedural scene data intact.
        scene3d = analysis.get("scene3d")
        if not isinstance(scene3d, dict):
            scene3d = {}
        if not isinstance(scene3d.get("components"), list):
            scene3d["components"] = []

        # Search using the English object name, even for Arabic UI.
        search_name = (
            recognition.get("search_name")
            or recognition.get("name")
            or scene3d.get("model_name")
            or ""
        )
        external_model = await search_3d_asset(search_name)

        # Add the external asset as an optional model.
        # Existing procedural components remain available as fallback.
        scene3d["external_model"] = external_model
                # Generate an AI technical illustration of the recognized object.
        components = scene3d.get("components") or []

        component_names = ", ".join(
            item.get("name", "")
            for item in components
            if isinstance(item, dict) and item.get("name")
        )

        sketch_prompt = (
            f"Object: {recognition.get('name', '')}. "
            f"Description: {recognition.get('description', '')}. "
            f"Visible parts: {component_names or 'main external parts'}."
        )

        technical_sketch = await generate_technical_sketch(sketch_prompt)
        analysis["technical_sketch"] = technical_sketch

        print(
            "3D MODEL SOURCE:",
            "3dassets.dev" if external_model else "procedural fallback",
        )

        return {
            "answer": format_answer(analysis, language),
            "analysis": analysis,
            "scene3d": scene3d,
            "quiz": analysis.get("quiz") or {},
            "follow_up_questions": analysis.get("follow_up_questions") or [],
            "format": "structured",
        }

    except HTTPException:
        raise
    except httpx.TimeoutException:
        raise HTTPException(504, "AI analysis timed out. Please try again.")
    except httpx.RequestError:
        raise HTTPException(502, "Could not connect to OpenRouter.")
    except (KeyError, IndexError, TypeError, ValueError) as error:
        print("Unexpected provider response:", str(error))
        raise HTTPException(502, "Unexpected response from the AI provider.")
    except Exception as error:
        print("Unexpected server error:", str(error))
        raise HTTPException(500, "An unexpected server error occurred.")
