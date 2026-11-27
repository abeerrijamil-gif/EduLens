
import os
import json
import re
import base64
from io import BytesIO

import httpx
import pillow_heif
from PIL import Image, UnidentifiedImageError
from dotenv import load_dotenv

from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware


# إعدادات المشروع
load_dotenv()
pillow_heif.register_heif_opener()

API_KEY = os.getenv("OPENROUTER_API_KEY")
MODEL = os.getenv("OPENROUTER_MODEL")
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"

app = FastAPI(title="EduLens API", version="3.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# تعليمات الذكاء الاصطناعي

SYSTEM_PROMPT = """
You are EduLens, a precise Physics and Engineering tutor.

Identify uploaded objects and explain their real science.

STRICT RULES:
- Never invent facts, laws, measurements or components.
- Include only laws genuinely relevant to the object.
- If uncertain, clearly say so.
- Keep explanations useful and concise.
- Follow the requested language exactly.
- Use correct equations and SI units.
- Do not invent physical measurements from images.
- Give at most one short example.
- Describe only scientifically justified components.


GENERAL 3D MODEL AND EXPLODED VIEW GENERATION:

Analyze the actual object shown in the uploaded image.
This system must work with ANY identifiable object, not a specific template.

Generate a structured 3D representation of the identified object.

The goal is to create an educational technical exploded view
that explains how the object's visible components relate to each other.

OBJECT ANALYSIS:
- Identify the object before generating its model.
- Identify only visible or reasonably inferable components.
- Never invent hidden internal mechanisms.
- Prioritize the object's actual shape and structure.
- If uncertain, use a simplified representation and explain the limitation.

COMPONENT DATA:
For every component, return:

- id: unique short identifier.
- name: component name in the requested language.
- function: actual function of the component.
- parent_id: id of its parent component, or null.
- geometry: supported geometric shape and dimensions.
- position: assembled position [x, y, z].
- exploded_position: separated display position [x, y, z].
- rotation: [x, y, z] in radians.
- material: visual material properties.
- animation: movement information.

SUPPORTED GEOMETRY:
- box
- sphere
- cylinder
- cone
- torus

GEOMETRY DIMENSIONS:
- box: [width, height, depth]
- sphere: [radius]
- cylinder: [top_radius, bottom_radius, height]
- cone: [radius, height]
- torus: [radius, tube_radius]

ASSEMBLY RULES:
- Use one consistent coordinate system.
- Position components according to their actual relationships.
- Components that connect physically must align in assembled view.
- exploded_position must separate components clearly for educational viewing.
- Keep the exploded arrangement organized and understandable.
- Do not scatter components randomly.
- Use relative visual dimensions, not invented physical measurements.
- Keep the complete model near the origin.

MOTION:
Only animate components that actually move in the real object.

Supported animation types:
- rotation
- oscillation
- none

For rotation, provide:
- type: rotation
- axis: x, y, or z
- speed: angular speed

For oscillation, provide:
- type: oscillation
- axis: x, y, or z
- speed: frequency
- amplitude: movement distance

For stationary components:
{
  "type": "none",
  "axis": "y",
  "speed": 0,
  "amplitude": 0
}

Never invent movement.

MODEL QUALITY:
- Prefer recognizable silhouettes over random geometric shapes.
- Use appropriate component proportions.
- Avoid unnecessary components.
- Include up to 8 important components.
- Do not claim the model is an exact CAD reconstruction.
- If the image does not reveal enough detail, state the limitation.

Return this exact scene3d structure:

{
  "model_name": "",
  "components": [
    {
      "id": "",
      "name": "",
      "function": "",
      "parent_id": null,
      "geometry": {
        "type": "box",
        "dimensions": [1, 1, 1]
      },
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
}

Return only components that belong to the identified object.
Return ONLY valid JSON. No Markdown or extra text.


Return ONLY valid JSON. No Markdown or extra text.

Use exactly this overall structure:

{
  "recognition": {
    "name": "",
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
        {
          "symbol": "",
          "meaning": "",
          "unit": ""
        }
      ],
      "application_to_object": "",
      "worked_example": ""
    }
  ],
  "scene3d": {
    "model_name": "",
    "components": [],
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

Keep each explanation brief.
Use no more than 3 scientific laws.
Quiz must test an important concept.
If no reliable 3D model can be described, return empty components.
"""



@app.get("/")
def home():
    return {
        "message": "EduLens API is running",
        "version": "3.0"
    }


# استخراج JSON بطريقة تتحمل النص الزائد
def extract_json(response_text):
    if isinstance(response_text, list):
        response_text = "\n".join(
            item.get("text", "")
            for item in response_text
            if isinstance(item, dict)
        )

    if not isinstance(response_text, str):
        return None

    cleaned = re.sub(
        r"<think>.*?</think>",
        "",
        response_text,
        flags=re.DOTALL | re.IGNORECASE
    ).strip()

    cleaned = re.sub(
        r"```(?:json)?|```",
        "",
        cleaned,
        flags=re.IGNORECASE
    ).strip()

    start = cleaned.find("{")
    if start == -1:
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
                    result = json.loads(cleaned[start:index + 1])
                    return result if isinstance(result, dict) else None
                except json.JSONDecodeError:
                    return None

    return None


# تجهيز النص للواجهة
def format_answer(data, language):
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
            "notes": "الإجابة الصحيحة"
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
            "notes": "Correct answer"
        }

    sections = []

    recognition = data.get("recognition") or {}
    explanation = data.get("explanation") or {}

    name = recognition.get("name", "")
    description = recognition.get("description", "")

    if name:
        sections.append(f"# {name}\n{description}")

    for field, label in [
        ("overview", "overview"),
        ("working_principle", "working"),
        ("energy_transformation", "energy")
    ]:
        value = explanation.get(field)
        if value:
            sections.append(f"**{labels[label]}**\n{value}")

    laws = data.get("laws") or []

    if laws:
        law_sections = []

        for law in laws[:3]:
            parts = [law.get("name", "")]

            if law.get("main_idea"):
                parts.append(law["main_idea"])

            if law.get("equation"):
                parts.append(
                    f"{labels['equation']}: {law['equation']}"
                )

            symbols = law.get("symbols") or []

            for symbol in symbols:
                parts.append(
                    f"{symbol.get('symbol', '')}: "
                    f"{symbol.get('meaning', '')} "
                    f"({symbol.get('unit', '')})"
                )

            if law.get("application_to_object"):
                parts.append(
                    f"{labels['application']}: "
                    f"{law['application_to_object']}"
                )

            if law.get("worked_example"):
                parts.append(
                    f"{labels['example']}: "
                    f"{law['worked_example']}"
                )

            law_sections.append("\n".join(parts))

        sections.append(
            f"**{labels['laws']}**\n\n"
            + "\n\n".join(law_sections)
        )

    quiz = data.get("quiz") or {}

    if quiz.get("question"):
        options = quiz.get("options") or []

        quiz_text = (
            f"**{labels['quiz']}**\n"
            f"{quiz['question']}"
        )

        for index, option in enumerate(options, 1):
            quiz_text += f"\n{index}. {option}"

        sections.append(quiz_text)

    return "\n\n".join(sections)


# تحليل الصور والأسئلة
@app.post("/analyze")
async def analyze(
    question: str = Form(""),
    subject: str = Form("Physics"),
    difficulty: str = Form("Beginner"),
    language: str = Form("en"),
    image: UploadFile = File(None)
):
    if not API_KEY:
        raise HTTPException(500, "OpenRouter API key is missing.")

    if not MODEL:
        raise HTTPException(500, "OpenRouter model is missing.")

    if not question.strip() and image is None:
        raise HTTPException(400, "Please provide an image or question.")

    if difficulty not in ["Beginner", "Intermediate", "Advanced"]:
        raise HTTPException(400, "Invalid difficulty level.")

    if language not in ["en", "ar"]:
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
Create a relevant 3D description and a short quiz.
Return the required JSON only.
"""

    content = [
        {
            "type": "text",
            "text": user_instruction
        }
    ]

    # معالجة الصورة وتحويلها إلى JPEG
    if image is not None:
        if not image.content_type or not image.content_type.startswith("image/"):
            raise HTTPException(400, "Please upload a valid image.")

        image_bytes = await image.read()

        if not image_bytes:
            raise HTTPException(400, "The uploaded image is empty.")

        if len(image_bytes) > 10 * 1024 * 1024:
            raise HTTPException(413, "Image must be smaller than 10 MB.")

        try:
            with Image.open(BytesIO(image_bytes)) as img:
                output = BytesIO()
                img.convert("RGB").save(
                    output,
                    format="JPEG",
                    quality=90
                )
                image_bytes = output.getvalue()

        except (UnidentifiedImageError, OSError, ValueError):
            raise HTTPException(
                400,
                "Could not read this image. Please try another image."
            )

        encoded_image = base64.b64encode(
            image_bytes
        ).decode("utf-8")

        content.append({
            "type": "image_url",
            "image_url": {
                "url": f"data:image/jpeg;base64,{encoded_image}"
            }
        })

    payload = {
        "model": MODEL,
        "messages": [
            {
                "role": "system",
                "content": SYSTEM_PROMPT
            },
            {
                "role": "user",
                "content": content
            }
        ],
        "temperature": 0.2,
        "max_tokens": 8000
    }

    headers = {
        "Authorization": f"Bearer {API_KEY}",
        "Content-Type": "application/json",
        "HTTP-Referer": "http://localhost:5173",
        "X-Title": "EduLens"
    }

    try:
        async with httpx.AsyncClient(timeout=180) as client:
            response = await client.post(
                OPENROUTER_URL,
                headers=headers,
                json=payload
            )

        if response.status_code != 200:
            raise HTTPException(
                502,
                "The AI provider could not complete the request. "
                + response.text[:500]
            )

        result = response.json()
        ai_message = result["choices"][0]["message"]["content"]
        print("FINISH REASON:", result["choices"][0].get("finish_reason"))
        print("RAW RESPONSE LENGTH:", len(ai_message))
        print("RAW RESPONSE END:", repr(ai_message[-1500:]))

        analysis = extract_json(ai_message)

        if analysis is None:
            raise HTTPException(
                502,
                "The AI returned an invalid response. Please try again."
            )

        if not isinstance(analysis.get("recognition"), dict):
            raise HTTPException(
                502,
                "The AI response is missing object recognition."
            )

        if not isinstance(analysis.get("explanation"), dict):
            raise HTTPException(
                502,
                "The AI response is missing the explanation."
            )

        return {
            "answer": format_answer(analysis, language),
            "analysis": analysis,
            "scene3d": analysis.get("scene3d") or {},
            "quiz": analysis.get("quiz") or {},
            "follow_up_questions": analysis.get("follow_up_questions") or [],
            "format": "structured"
        }

    except HTTPException:
        raise

    except httpx.TimeoutException:
        raise HTTPException(
            504,
            "AI analysis timed out. Please try again."
        )

    except httpx.RequestError:
        raise HTTPException(
            502,
            "Could not connect to OpenRouter."
        )

    except (KeyError, IndexError, TypeError, ValueError):
        raise HTTPException(
            502,
            "Unexpected response from the AI provider."
        )

    except Exception:
        raise HTTPException(
            500,
            "An unexpected server error occurred."
        )
