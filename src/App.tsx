import { useEffect, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth, cerrarSesionGlobal } from "./lib/firebase";
import "./App.css";

type Lang = "es" | "en";
type Theme = "dark" | "light";

interface PredictionRecord {
  id: string;
  archivo: string;
  sujeto: string;
  confianza: number;
  latenciaSeg: number;
  modo: "API" | "Demo local";
}

const COPY = {
  es: {
    brand: "LVC · UPT",
    backHome: "← Inicio",
    eyebrow: "Laboratorio de Visión por Computadora · Plugin Biométrico",
    title: "Reconocimiento Biométrico de Palma (NIR)",
    subtitle:
      "Preprocesamiento Wavelet DWT (Nivel 2) y clasificación mediante Red Neuronal Convolucional sobre imágenes normalizadas a 128×128 px.",
    controlTitle: "Control de captura",
    readyBadge: "Listo",
    analyzingBadge: "Procesando",
    uploadStrong: "Arrastra una imagen o haz clic para seleccionar",
    uploadHint: "PNG, JPG o TIF · Espectro NIR (128×128 px)",
    cameraBtn: "Usar cámara web",
    captureBtn: "Capturar palma",
    analyzeBtn: "Analizar identidad",
    clearBtn: "Limpiar",
    previewTitle: "Visor óptico",
    previewEmpty: "Selecciona una imagen o activa la cámara para visualizarla",
    statusReady: "Modelo listo.",
    statusAnalyzing: "Ejecutando Wavelet DWT e inferencia CNN...",
    tableTitle: "Historial de análisis",
    colFile: "Muestra",
    colSubject: "Identidad predicha",
    colConfidence: "Confianza (Softmax)",
    colLatency: "Latencia",
    colMode: "Origen",
    emptyTable: "Aún no hay análisis registrados en esta sesión.",
    guestBadge: "Sesión de invitado",
    signOut: "Cerrar sesión",
    noApiNotice:
      "Sin VITE_API_URL configurado en .env.local: al analizar se mostrará un registro de prueba local hasta conectar el servidor Python.",
  },
  en: {
    brand: "LVC · UPT",
    backHome: "← Home",
    eyebrow: "Computer Vision Laboratory · Biometric Plugin",
    title: "Palmprint Biometric Recognition (NIR)",
    subtitle:
      "Wavelet DWT preprocessing (Level 2) and Convolutional Neural Network classification over 128×128 px normalized images.",
    controlTitle: "Capture control",
    readyBadge: "Ready",
    analyzingBadge: "Processing",
    uploadStrong: "Drag an image or click to browse",
    uploadHint: "PNG, JPG or TIF · NIR Spectrum (128×128 px)",
    cameraBtn: "Use webcam",
    captureBtn: "Capture palm",
    analyzeBtn: "Analyze identity",
    clearBtn: "Clear",
    previewTitle: "Optical viewfinder",
    previewEmpty: "Select an image or enable the camera to preview it",
    statusReady: "Model ready.",
    statusAnalyzing: "Running Wavelet DWT and CNN inference...",
    tableTitle: "Analysis history",
    colFile: "Sample",
    colSubject: "Predicted identity",
    colConfidence: "Confidence (Softmax)",
    colLatency: "Latency",
    colMode: "Source",
    emptyTable: "No analyses recorded in this session yet.",
    guestBadge: "Guest session",
    signOut: "Sign out",
    noApiNotice:
      "VITE_API_URL is not set in .env.local: analyzing will log a local preview entry until the Python inference server is connected.",
  },
};

export function App() {
  const [lang, setLang] = useState<Lang>("es");
  const [theme, setTheme] = useState<Theme>("dark");
  const [user, setUser] = useState<User | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<PredictionRecord[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const t = COPY[lang];
  const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim();

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
    });
    return () => unsub();
  }, []);

  const stopCamera = () => {
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const handleFileChange = async (file?: File) => {
    if (!file) return;
    stopCamera();
    setErrorMsg(null);
    setSelectedFile(file);
    setFileName(file.name);
    const isTiff = /\.(tif|tiff)$/i.test(file.name);
    if (!isTiff) {
      setPreviewUrl(URL.createObjectURL(file));
      return;
    }
    setPreviewUrl(null);
    const apiUrl = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
    if (!apiUrl) {
      setErrorMsg("Configura VITE_API_URL para previsualizar archivos TIF.");
      return;
    }
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${apiUrl}/preview`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) throw new Error("No se pudo generar la vista previa TIF");
      const data = await res.json();
      if (data?.previewUrl) {
        setPreviewUrl(data.previewUrl);
      }
    } catch {
      setErrorMsg("El navegador no muestra .tif directamente; el archivo sí se puede analizar.");
    }
  };

  const handleStartCamera = async () => {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      setPreviewUrl(null);
      setSelectedFile(null);
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setErrorMsg(
        lang === "es"
          ? "No se pudo acceder a la cámara web."
          : "Could not access the webcam."
      );
    }
  };

  const handleCaptureFrame = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(videoRef.current, 0, 0, 128, 128);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const capturedFile = new File([blob], "captura_palma_nir.png", {
        type: "image/png",
      });
      stopCamera();
      setSelectedFile(capturedFile);
      setFileName(capturedFile.name);
      setPreviewUrl(URL.createObjectURL(capturedFile));
    }, "image/png");
  };

  const handleClear = () => {
    stopCamera();
    setSelectedFile(null);
    setFileName("");
    setPreviewUrl(null);
    setErrorMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleAnalyze = async () => {
    if (!selectedFile && !previewUrl) return;
    setLoading(true);
    setErrorMsg(null);
    const start = performance.now();

    try {
      if (apiUrl && selectedFile) {
        const formData = new FormData();
        formData.append("file", selectedFile);

        const res = await fetch(`${apiUrl}/predict`, {
          method: "POST",
          body: formData,
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const data = await res.json();
        const elapsed = (performance.now() - start) / 1000;

        setHistory((prev) => [
          {
            id: crypto.randomUUID(),
            archivo: fileName || "muestra.png",
            sujeto: String(data.sujeto ?? data.identity ?? "Desconocido"),
            confianza: Number(data.confianza ?? data.confidence ?? 0),
            latenciaSeg: Number(
              data.latenciaMs ? data.latenciaMs / 1000 : elapsed
            ),
            modo: "API",
          },
          ...prev,
        ]);
      } else {
        await new Promise((r) => setTimeout(r, 450));
        const elapsed = (performance.now() - start) / 1000;
        setHistory((prev) => [
          {
            id: crypto.randomUUID(),
            archivo: fileName || "muestra_local.png",
            sujeto: "Pendiente de backend (VITE_API_URL)",
            confianza: 0,
            latenciaSeg: elapsed,
            modo: "Demo local",
          },
          ...prev,
        ]);
      }
    } catch {
      setErrorMsg(
        lang === "es"
          ? "Error al conectar con el servicio de inferencia. Verifica VITE_API_URL."
          : "Failed to reach the inference service. Check VITE_API_URL."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-shell">
      <div className="contenedor">
        {/* Barra superior estilo UI Kit */}
        <header className="barra-superior">
          <nav className="barra" aria-label="Navegación">
            <span className="barra__marca">{t.brand}</span>
            <a className="barra__enlace" href="https://lvcupt.cloud">
              {t.backHome}
            </a>
          </nav>

          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <span className="etiqueta etiqueta--neutra">
              {user?.email ?? t.guestBadge}
            </span>
            {user && (
              <button
                type="button"
                className="btn btn--contorno"
                onClick={() => cerrarSesionGlobal()}
              >
                {t.signOut}
              </button>
            )}
          </div>
        </header>

        {/* Encabezado principal */}
        <section className="hero">
          <p className="eyebrow">{t.eyebrow}</p>
          <h1 className="hero__titulo">{t.title}</h1>
          <p className="hero__subtitulo">{t.subtitle}</p>
        </section>

        {/* Tarjetas de Control y Visor */}
        <section className="rejilla-principal">
          <div className="tarjeta">
            <div className="tarjeta__cabecera">
              <span>{t.controlTitle}</span>
              <span className="etiqueta">
                {loading ? t.analyzingBadge : t.readyBadge}
              </span>
            </div>

            <div className="tarjeta__cuerpo">
              <label
                className="subida"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFileChange(e.dataTransfer.files?.[0]);
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
                <span style={{ fontSize: "1.4rem", color: "var(--brand-500)" }}>
                  ＋
                </span>
                <strong>{t.uploadStrong}</strong>
                <span>{t.uploadHint}</span>
              </label>

              <div className="fila-botones">
                <button
                  type="button"
                  className="btn btn--primario"
                  disabled={(!selectedFile && !previewUrl) || loading}
                  onClick={handleAnalyze}
                >
                  {t.analyzeBtn}
                </button>

                {!cameraActive ? (
                  <button
                    type="button"
                    className="btn btn--contorno"
                    onClick={handleStartCamera}
                  >
                    {t.cameraBtn}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn--contorno"
                    onClick={handleCaptureFrame}
                  >
                    {t.captureBtn}
                  </button>
                )}

                {(previewUrl || cameraActive) && (
                  <button
                    type="button"
                    className="btn btn--peligro"
                    onClick={handleClear}
                  >
                    {t.clearBtn}
                  </button>
                )}
              </div>

              {!apiUrl && <p className="aviso">{t.noApiNotice}</p>}
              {errorMsg && (
                <p className="aviso" style={{ color: "#ef4444" }}>
                  {errorMsg}
                </p>
              )}
            </div>

            <div className="tarjeta__pie">
              <span className="estado-linea">
                <span
                  className={`punto-estado ${
                    loading ? "punto-estado--cargando animate-pulse" : ""
                  }`}
                />
                {loading ? t.statusAnalyzing : t.statusReady}
              </span>
              {fileName && <span>{fileName}</span>}
            </div>
          </div>

          <div className="tarjeta">
            <div className="tarjeta__cabecera">
              <span>{t.previewTitle}</span>
              <span className="etiqueta etiqueta--neutra">128 × 128 px</span>
            </div>

            <div className="tarjeta__cuerpo">
              <div className="visor">
                <span className="visor__esquina visor__esquina--tl" />
                <span className="visor__esquina visor__esquina--tr" />
                <span className="visor__esquina visor__esquina--bl" />
                <span className="visor__esquina visor__esquina--br" />

                {cameraActive ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="visor__video"
                  />
                ) : previewUrl ? (
                  <img
                    src={previewUrl}
                    alt={fileName || "Vista previa de palma"}
                    className="visor__imagen"
                  />
                ) : (
                  <span style={{ color: "var(--texto-suave)", fontSize: "0.86rem", textAlign: "center", maxWidth: "28ch" }}>
                    {t.previewEmpty}
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Tabla de resultados */}
        <section className="tarjeta">
          <div className="tarjeta__cabecera">
            <span>{t.tableTitle}</span>
            <span className="etiqueta etiqueta--neutra">
              {history.length}
            </span>
          </div>

          <div className="tabla-contenedor">
            <table className="tabla">
              <thead>
                <tr>
                  <th>{t.colFile}</th>
                  <th>{t.colSubject}</th>
                  <th>{t.colConfidence}</th>
                  <th>{t.colLatency}</th>
                  <th>{t.colMode}</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      style={{ color: "var(--texto-suave)", textAlign: "center" }}
                    >
                      {t.emptyTable}
                    </td>
                  </tr>
                ) : (
                  history.map((item) => (
                    <tr key={item.id}>
                      <td>{item.archivo}</td>
                      <td>
                        <strong>{item.sujeto}</strong>
                      </td>
                      <td className="num">
                        {item.confianza > 0
                          ? `${item.confianza.toFixed(2)}%`
                          : "—"}
                      </td>
                      <td className="num">{item.latenciaSeg.toFixed(2)} s</td>
                      <td>
                        <span
                          className={`etiqueta ${
                            item.modo === "Demo local" ? "etiqueta--neutra" : ""
                          }`}
                        >
                          {item.modo}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Dock flotante de idioma y tema */}
      <div className="dock" role="group" aria-label="Preferencias">
        <button
          type="button"
          aria-pressed={lang === "es"}
          onClick={() => setLang("es")}
        >
          ES
        </button>
        <button
          type="button"
          aria-pressed={lang === "en"}
          onClick={() => setLang("en")}
        >
          EN
        </button>
        <button
          type="button"
          aria-pressed={theme === "dark"}
          title="Cambiar tema"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        >
          ◐
        </button>
      </div>
    </div>
  );
}

export default App;