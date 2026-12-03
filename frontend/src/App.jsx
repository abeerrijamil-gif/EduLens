


import { useRef, useState } from "react";
import Scene3D from "./Scene3D";
import TechnicalSketch from "../TechnicalSketch";
import "../TechnicalSketch.css";
import "./App.css";

const API_URL = "https://edulens-api-gnys.onrender.com/analyze";

function extractAnalysis(value) {
  if (!value || typeof value !== "string") return null;

  const cleaned = value
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");

    if (start === -1 || end === -1) return null;

    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function formatAnalysis(data, language) {
  const ar = language === "ar";

  const labels = ar
    ? {
        overview: "الفكرة",
        working: "كيف يعمل؟",
        energy: "تحول الطاقة",
        laws: "القوانين المرتبطة",
        equation: "المعادلة",
        application: "التطبيق",
        symbols: "الرموز",
        notes: "ملاحظات مهمة"
      }
    : {
        overview: "Overview",
        working: "How it works",
        energy: "Energy",
        laws: "Related laws",
        equation: "Equation",
        application: "Application",
        symbols: "Symbols",
        notes: "Important notes"
      };

  const sections = [];
  const recognition = data.recognition || {};
  const explanation = data.explanation || {};

  if (recognition.name) sections.push(recognition.name);
  if (recognition.description) sections.push(recognition.description);

  if (explanation.overview) {
    sections.push(`${labels.overview}\n${explanation.overview}`);
  }

  if (explanation.working_principle) {
    sections.push(`${labels.working}\n${explanation.working_principle}`);
  }

  if (explanation.energy_transformation) {
    sections.push(`${labels.energy}\n${explanation.energy_transformation}`);
  }

  const laws = Array.isArray(data.laws) ? data.laws.slice(0, 3) : [];

  laws.forEach((law) => {
    const parts = [];

    if (law.name) parts.push(law.name);
    if (law.main_idea) parts.push(law.main_idea);

    if (law.equation) {
      parts.push(`${labels.equation}: ${law.equation}`);
    }

    if (Array.isArray(law.symbols) && law.symbols.length) {
      const symbols = law.symbols
        .map((item) => {
          const unit = item.unit ? ` (${item.unit})` : "";
          return `${item.symbol}: ${item.meaning}${unit}`;
        })
        .join("\n");

      parts.push(`${labels.symbols}\n${symbols}`);
    }

    if (law.application_to_object) {
      parts.push(`${labels.application}: ${law.application_to_object}`);
    }

    sections.push(parts.join("\n"));
  });

  if (Array.isArray(data.important_notes) && data.important_notes.length) {
    sections.push(
      `${labels.notes}\n${data.important_notes.join("\n")}`
    );
  }

  return sections.filter(Boolean).join("\n\n");
}

function FormattedAnswer({ text }) {
  const lines = String(text || "").split("\n");

  return (
    <div className="formatted-answer">
      {lines.map((line, index) => {
        const value = line.trim();

        if (!value) {
          return <div className="answer-space" key={index} />;
        }

        if (value.startsWith("#")) {
          return (
            <h3 key={index}>
              {value.replace(/^#+\s*/, "")}
            </h3>
          );
        }

        if (value.startsWith("- ") || value.startsWith("• ")) {
          return <p key={index}>• {value.slice(2)}</p>;
        }

        const colonIndex = value.indexOf(":");

        if (colonIndex > 0 && colonIndex < 35) {
          return (
            <p key={index}>
              <strong>{value.slice(0, colonIndex)}:</strong>
              {value.slice(colonIndex + 1)}
            </p>
          );
        }

        return <p key={index}>{value}</p>;
      })}
    </div>
  );
}

function getAnswer(data, language) {
  if (data?.analysis && typeof data.analysis === "object") {
    return formatAnalysis(data.analysis, language);
  }

  if (typeof data?.answer === "string") {
    const parsed = extractAnalysis(data.answer);

    if (parsed) return formatAnalysis(parsed, language);

    return data.answer;
  }

  return language === "ar"
    ? "لم تصل نتيجة من الذكاء الاصطناعي."
    : "No answer was returned.";
}

function App() {
  const [language, setLanguage] = useState("en");
  const [page, setPage] = useState("home");
  const [subject, setSubject] = useState("");
  const [image, setImage] = useState(null);
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [difficulty, setDifficulty] = useState("Beginner");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState("");

  // Store the 3D model data returned by the backend.
  const [scene3d, setScene3d] = useState(null);
  const [selectedPart, setSelectedPart] = useState(null);
  const [exploded, setExploded] = useState(false);

  const uploadRef = useRef(null);
  const cameraRef = useRef(null);

  const isArabic = language === "ar";

  const content = {
    en: {
      home: "Home",
      about: "About",
      subjects: "Subjects",
      title: "Discover the Science Around You.",
      description:
        "Turn everyday objects into extraordinary learning experiences. Explore, understand, and discover the science behind everything.",
      start: "Start Learning",
      explore: "Explore EduLens",
      journey: "YOUR LEARNING JOURNEY",
      choose: "Explore your world.",
      physics: "Physics",
      engineering: "Engineering",
      physicsDesc:
        "Discover the physical laws and phenomena behind everyday objects.",
      engineeringDesc:
        "Understand the systems, machines, and designs around you.",
      back: "Back to Subjects",
      upload: "Upload an Image",
      camera: "Take a Photo",
      chat: "Ask EduLens",
      chatHint: "Type a question about the object...",
      send: "Send",
      level: "Explanation Level",
      beginner: "Beginner",
      intermediate: "Intermediate",
      advanced: "Advanced",
      workspace: "Your Learning Space",
      selectImage: "Choose an image to explore its science.",
      noImage: "No image selected yet",
      footer: "Discover · Understand · Learn",
      analyzing: "EduLens is analyzing your image...",
      errorTitle: "Analysis failed",
      imageReady: "Your image is ready for analysis."
    },
    ar: {
      home: "الرئيسية",
      about: "عن البرنامج",
      subjects: "المواد",
      title: "اكتشف العلوم من حولك.",
      description:
        "حوّل الأشياء اليومية إلى تجارب تعليمية مميزة. استكشف وافهم واكتشف العلم وراء كل شيء.",
      start: "ابدأ التعلم",
      explore: "اكتشف EduLens",
      journey: "رحلتك التعليمية",
      choose: "استكشف العالم من حولك.",
      physics: "الفيزياء",
      engineering: "الهندسة",
      physicsDesc:
        "اكتشف القوانين والظواهر الفيزيائية الموجودة في الأشياء اليومية.",
      engineeringDesc:
        "افهم الأنظمة والآلات والتصميمات الموجودة من حولك.",
      back: "العودة إلى المواد",
      upload: "ارفع صورة",
      camera: "التقط صورة",
      chat: "اسأل EduLens",
      chatHint: "اكتب سؤالًا عن الجسم...",
      send: "إرسال",
      level: "مستوى الشرح",
      beginner: "مبتدئ",
      intermediate: "متوسط",
      advanced: "متقدم",
      workspace: "مساحة التعلم الخاصة بك",
      selectImage: "اختر صورة لاكتشاف العلوم المرتبطة بها.",
      noImage: "لم يتم اختيار صورة بعد",
      footer: "اكتشف · افهم · تعلّم",
      analyzing: "يقوم EduLens بتحليل الصورة...",
      errorTitle: "تعذّر التحليل",
      imageReady: "الصورة جاهزة للتحليل."
    }
  };

  const t = content[language];

  function chooseSubject(selected) {
    setSubject(selected);
    setPage("workspace");
    setImage(null);
    setMessages([]);
    setScene3d(null);
    setSelectedPart(null);
    setExploded(false);
    setError("");
    setQuestion("");
  }

  async function sendToAI(formData) {
    const response = await fetch(API_URL, {
      method: "POST",
      body: formData
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.detail || "Could not contact the AI service."
      );
    }

    const returnedScene = data.scene3d || data.analysis?.scene3d || null;

return {
  answer: getAnswer(data, language),
  scene3d: returnedScene
    ? {
        ...returnedScene,
        technical_sketch: data.analysis?.technical_sketch || null,
      }
    : null,
};
  }

  async function analyzeFile(file) {
    if (!file || isAnalyzing) return;

    setIsAnalyzing(true);
    setError("");
    setMessages([]);
    setScene3d(null);
    setSelectedPart(null);
    setExploded(false);

    const formData = new FormData();

    const automaticQuestion =
      language === "ar"
        ? "تعرّف على الجسم في الصورة بنفسك. اشرح آلية عمله باختصار، واذكر القوانين المرتبطة به فقط مع معادلاتها. قدّم نتيجة دقيقة ومنظمة باللغة العربية، ولا تخمّن أي معلومة."
        : "Identify the object in the image yourself. Briefly explain how it works and include only the relevant scientific laws and equations. Be accurate, concise, and do not guess.";

    formData.append("question", automaticQuestion);
    formData.append("subject", subject);
    formData.append("difficulty", difficulty);
    formData.append("language", language);
    formData.append("image", file);

    try {
      const result = await sendToAI(formData);

      setMessages([
        {
          role: "assistant",
          text: result.answer
        }
      ]);

      setScene3d(result.scene3d);
      setSelectedPart(null);
      setExploded(false);
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setIsAnalyzing(false);
    }
  }

  function handleImage(event) {
    const file = event.target.files?.[0];

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setError(
        language === "ar"
          ? "يرجى اختيار صورة صحيحة."
          : "Please choose a valid image."
      );
      event.target.value = "";
      return;
    }

    const preview = URL.createObjectURL(file);

    setImage({ file, preview });
    setError("");
    setMessages([]);
    setScene3d(null);
    setSelectedPart(null);
    setExploded(false);

    analyzeFile(file);

    event.target.value = "";
  }

  async function sendMessage(event) {
    event.preventDefault();

    const userQuestion = question.trim();

    if (!userQuestion || isAnalyzing) return;

    setQuestion("");
    setError("");

    setMessages((previous) => [
      ...previous,
      { role: "user", text: userQuestion }
    ]);

    const formData = new FormData();

    formData.append("question", userQuestion);
    formData.append("subject", subject);
    formData.append("difficulty", difficulty);
    formData.append("language", language);

    if (image?.file) {
      formData.append("image", image.file);
    }

    setIsAnalyzing(true);

    try {
      const result = await sendToAI(formData);

      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          text: result.answer
        }
      ]);

      if (result.scene3d) {
        setScene3d(result.scene3d);
      }
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setIsAnalyzing(false);
    }
  }

  function goHome() {
    setPage("home");
    setSubject("");
    setImage(null);
    setMessages([]);
    setScene3d(null);
    setSelectedPart(null);
    setExploded(false);
    setError("");
    setQuestion("");
  }

  const has3DModel =
  (Array.isArray(scene3d?.components) && scene3d.components.length > 0) ||
  Boolean(scene3d?.external_model?.model_url) ||
  Boolean(scene3d?.technical_sketch);

  return (
    <div
      className={`app ${isArabic ? "arabic" : ""}`}
      dir={isArabic ? "rtl" : "ltr"}
    >
      <header className="navbar">
        <button className="brand" onClick={goHome}>
          <span className="brand-mark">E</span>
          <span>EduLens</span>
          <span className="brand-dot">.</span>
        </button>

        <nav className="nav-links">
          <button onClick={goHome}>{t.home}</button>
          <button onClick={() => setPage("home")}>{t.about}</button>
          <button onClick={() => setPage("subjects")}>
            {t.subjects}
          </button>
        </nav>

        <button
          className="language-button"
          onClick={() => setLanguage(isArabic ? "en" : "ar")}
        >
          {isArabic ? "English" : "العربية"}
        </button>
      </header>

      {page === "home" && (
        <main>
          <section className="hero">
            <div className="hero-copy">
              <span className="eyebrow">
                <span className="eyebrow-dot"></span>
                A NEW WAY TO EXPERIENCE SCIENCE
              </span>

              <h1>{t.title}</h1>
              <p>{t.description}</p>

              <div className="hero-actions">
                <button
                  className="primary-button"
                  onClick={() => setPage("subjects")}
                >
                  {t.start}
                  <span>↗</span>
                </button>

                <button
                  className="secondary-button"
                  onClick={() => setPage("subjects")}
                >
                  {t.explore}
                </button>
              </div>

              <div className="hero-note">
                <span></span>
                SCIENCE IS CLOSER THAN YOU THINK
              </div>
            </div>

            <div className="science-visual">
              <div className="orbit orbit-one"></div>
              <div className="orbit orbit-two"></div>
              <div className="orbit orbit-three"></div>

              <div className="science-core">
                <div className="atom">
                  <span></span>
                  <i></i>
                  <b></b>
                </div>
              </div>

              <div className="floating-card physics-float">
                <small>PHYSICS</small>
                <strong>Motion & Energy</strong>
              </div>

              <div className="floating-card engineering-float">
                <small>ENGINEERING</small>
                <strong>Design & Motion</strong>
              </div>

              <span className="orbit-point point-one"></span>
              <span className="orbit-point point-two"></span>
              <span className="orbit-point point-three"></span>
            </div>
          </section>

          <section className="intro-section">
            <p className="eyebrow">{t.journey}</p>
            <h2>{t.choose}</h2>

            <button
              className="primary-button"
              onClick={() => setPage("subjects")}
            >
              {t.start}
              <span>↗</span>
            </button>
          </section>
        </main>
      )}

      {page === "subjects" && (
        <main className="subjects-page">
          <section className="section-heading">
            <p className="eyebrow">{t.journey}</p>
            <h1>{t.choose}</h1>
          </section>

          <section className="subject-cards">
            <button
              className="subject-card"
              onClick={() => chooseSubject("Physics")}
            >
              <span className="subject-number">01</span>
              <span className="subject-icon">PHY</span>
              <h2>{t.physics}</h2>
              <p>{t.physicsDesc}</p>
              <span className="card-arrow">↗</span>
            </button>

            <button
              className="subject-card"
              onClick={() => chooseSubject("Engineering")}
            >
              <span className="subject-number">02</span>
              <span className="subject-icon">ENG</span>
              <h2>{t.engineering}</h2>
              <p>{t.engineeringDesc}</p>
              <span className="card-arrow">↗</span>
            </button>
          </section>
        </main>
      )}

      {page === "workspace" && (
        <main className="workspace-page">
          <button
            className="back-button"
            onClick={() => setPage("subjects")}
          >
            {t.back}
          </button>

          <section className="workspace-heading">
            <p className="eyebrow">{t.workspace}</p>
            <h1>
              {subject === "Physics" ? t.physics : t.engineering}
            </h1>
            <p>{t.selectImage}</p>
          </section>

          <section className="workspace-grid">
            <div className="input-panel">
              <h2>{t.upload}</h2>

              <button
                className="upload-area"
                onClick={() => uploadRef.current?.click()}
              >
                <span className="upload-symbol">↑</span>
                <strong>{t.upload}</strong>
                <small>JPG, PNG, HEIC</small>
              </button>

              <input
                ref={uploadRef}
                type="file"
                accept="image/*"
                hidden
                onChange={handleImage}
              />

              <button
                className="camera-button"
                onClick={() => cameraRef.current?.click()}
              >
                {t.camera}
              </button>

              <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                onChange={handleImage}
              />

              {image ? (
                <div className="image-preview">
                  <img src={image.preview} alt="Selected object" />
                </div>
              ) : (
                <p className="empty-image">{t.noImage}</p>
              )}

              <div className="difficulty-control">
                <label>{t.level}</label>
                <select
                  value={difficulty}
                  onChange={(event) =>
                    setDifficulty(event.target.value)
                  }
                >
                  <option value="Beginner">{t.beginner}</option>
                  <option value="Intermediate">{t.intermediate}</option>
                  <option value="Advanced">{t.advanced}</option>
                </select>
              </div>
            </div>

            <div className="chat-panel">
              <div className="chat-heading">
                <div>
                  <p className="eyebrow">EDULENS AI</p>
                  <h2>{t.chat}</h2>
                </div>
                <span className="status-dot"></span>
              </div>

              <div className="chat-messages">
                {messages.length === 0 && !isAnalyzing && (
                  <div className="chat-welcome">
                    <div className="chat-decoration">E</div>
                    <h3>{t.chat}</h3>
                    <p>
                      {image ? t.imageReady : t.chatHint}
                    </p>
                  </div>
                )}

                {messages.map((message, index) => (
                  <div
                    className={
                      message.role === "user"
                        ? "user-message"
                        : "assistant-message"
                    }
                    key={index}
                    dir="auto"
                  >
                    {message.role === "assistant" ? (
                      <FormattedAnswer text={message.text} />
                    ) : (
                      message.text
                    )}
                  </div>
                ))}

                {isAnalyzing && (
                  <div className="assistant-message" dir="auto">
                    {t.analyzing}
                  </div>
                )}

                {error && (
                  <div className="assistant-message" dir="auto">
                    {t.errorTitle}: {error}
                  </div>
                )}
              </div>

              <form className="chat-form" onSubmit={sendMessage}>
                <input
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  placeholder={t.chatHint}
                  disabled={isAnalyzing}
                />

                <button type="submit" disabled={isAnalyzing}>
                  {t.send}
                </button>
              </form>
            </div>
          </section>

          {has3DModel && (
            <section className="edulens-model-exploration">
              <TechnicalSketch
                sceneData={scene3d}
                exploded={exploded}
                selectedPart={selectedPart}
                onSelectPart={setSelectedPart}
                language={language}
              />
              <Scene3D
                sceneData={scene3d}
                exploded={exploded}
                onExplodedChange={setExploded}
                selectedPart={selectedPart}
                onSelectPart={setSelectedPart}
              />
            </section>
          )}
        </main>
      )}

      <footer className="footer">
        <strong>EduLens.</strong>
        <span>{t.footer}</span>
      </footer>
    </div>
  );
}

export default App;