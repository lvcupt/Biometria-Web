import { useEffect, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth, cerrarSesionGlobal } from "./lib/firebase";
import * as XLSX from "xlsx";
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
    title: "Reconocimiento Biométrico",
    subtitle:
      "Identificación de sujetos mediante Red Neuronal Convolucional (CNN) sobre muestras biométricas normalizadas a 128×128 px en escala de grises.",
    controlTitle: "Control de captura",
    readyBadge: "Listo",
    analyzingBadge: "Procesando",
    uploadStrong: "Arrastra una imagen o haz clic para seleccionar",
    uploadHint: "PNG, JPG, TIF, BMP o WEBP · Escala de grises (128×128 px)",
    cameraBtn: "Usar cámara web",
    captureBtn: "Capturar palma",
    analyzeBtn: "Analizar identidad",
    clearBtn: "Limpiar",
    previewTitle: "Visor biométrico",
    previewEmpty: "Selecciona una imagen o activa la cámara para visualizarla",
    statusReady: "Modelo listo.",
    statusAnalyzing: "Ejecutando Wavelet DWT e inferencia CNN...",
    tableTitle: "Historial de análisis",
    exportBtn: "Exportar a Excel",
    colFile: "Muestra",
    colSubject: "Identidad predicha",
    colConfidence: "Confianza (Softmax)",
    colLatency: "Latencia",
    colMode: "Origen",
    emptyTable: "Aún no hay análisis registrados en esta sesión.",
    guestBadge: "En línea",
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
    uploadHint: "PNG, JPG, TIF, BMP or WEBP · Grayscale (128×128 px)",
    cameraBtn: "Use webcam",
    captureBtn: "Capture palm",
    analyzeBtn: "Analyze identity",
    clearBtn: "Clear",
    previewTitle: "Optical viewfinder",
    previewEmpty: "Select an image or enable the camera to preview it",
    statusReady: "Model ready.",
    statusAnalyzing: "Running Wavelet DWT and CNN inference...",
    tableTitle: "Analysis history",
    exportBtn: "Export to Excel",
    colFile: "Sample",
    colSubject: "Predicted identity",
    colConfidence: "Confidence (Softmax)",
    colLatency: "Latency",
    colMode: "Source",
    emptyTable: "No analyses recorded in this session yet.",
    guestBadge: "Online",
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
  const [showStats, setShowStats] = useState(false);

  const computedStats = (() => {
    if (!history || history.length === 0) return null;
    const total = history.length;
    const parseNum = (v: any) => parseFloat(String(v ?? '0').replace(/[^0-9.]/g, '')) || 0;

    let sumConf = 0;
    let sumLat = 0;
    const counts: Record<string, number> = {};

    history.forEach((item: any) => {
      const vals = Object.values(item);
      // Confianza: campo con '%' o propiedad confidence/confianza
      const confVal = item.confidence ?? item.confianza ?? vals.find((v) => typeof v === 'string' && v.includes('%')) ?? 0;
      sumConf += parseNum(confVal);

      // Latencia: campo numérico o texto terminado en ' s'
      const latVal = item.latenciaSeg ?? item.latency ?? item.latencia ?? item.latencyText ?? item.latenciaText ??
        vals.find((v) => typeof v === 'string' && /^\d+\.\d+\s*s$/i.test(v.trim())) ?? 0;
      sumLat += parseNum(latVal);

      // Identidad: campo identity/identidad o texto que empiece con ID- / SC / Desconocido / Unknown
      const idVal = item.identity ?? item.identidad ?? item.identidadPredicha ?? item.subject ??
        vals.find((v) => typeof v === 'string' && /^(ID-|SC\d+|Desconocido|Unknown)/i.test(v.trim())) ?? 'N/A';
      const idStr = String(idVal);
      counts[idStr] = (counts[idStr] || 0) + 1;
    });

    const topEntry = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    return {
      total,
      avgConf: (sumConf / total).toFixed(2),
      avgLat: (sumLat / total).toFixed(3),
      topId: topEntry ? `${topEntry[0]} (${topEntry[1]}/${total})` : 'N/A'
    };
  })();;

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
      setErrorMsg('');
      (async () => { try { const fd = new FormData(); fd.append('file', file); const r = await fetch(`${apiUrl}/preview`, { method: 'POST', body: fd }); if (r.ok) { const u = URL.createObjectURL(await r.blob()); setPreviewUrl(u); } } catch (e) {} })();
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

  const handleExportExcel = () => {
    if (history.length === 0) return;

    const rows = history.map((item, idx) => ({
      "#": idx + 1,
      Muestra: item.archivo,
      "Identidad predicha": item.sujeto,
      "Confianza (%)": Number(item.confianza.toFixed(2)),
      "Latencia (s)": Number(item.latenciaSeg.toFixed(3)),
      Origen: item.modo,
    }));

    const worksheet = XLSX.utils.json_to_sheet(rows);
    worksheet["!cols"] = [
      { wch: 5 },
      { wch: 28 },
      { wch: 20 },
      { wch: 16 },
      { wch: 14 },
      { wch: 16 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Resultados_NIR");

    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    XLSX.writeFile(workbook, `Biometria_NIR_${stamp}.xlsx`);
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
            <span className="etiqueta etiqueta--neutra"><span style={{ display: "inline-block", width: "9px", height: "9px", borderRadius: "50%", backgroundColor: "#22c55e", boxShadow: "0 0 0 4px rgba(34, 197, 94, 0.22)", marginRight: "8px", verticalAlign: "middle" }} />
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
                  <button style={{ padding: "0.62rem 1.15rem", borderRadius: "10px", border: "1px solid rgba(239, 68, 68, 0.45)", background: "rgba(239, 68, 68, 0.12)", color: "#f87171", fontWeight: 600, fontSize: "0.9rem", cursor: "pointer" }}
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
                <p className="aviso" style={{ padding: "0.6rem 1.1rem", borderRadius: "10px", border: "1px solid rgba(239, 68, 68, 0.45)", background: "rgba(239, 68, 68, 0.12)", color: "#f87171", fontWeight: 600, cursor: "pointer" }}>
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
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <span>{t.tableTitle}</span>
              <span className="etiqueta etiqueta--neutra">
                {history.length}
              </span>
            </div>
            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setShowStats((prev) => !prev)}
                disabled={history.length === 0}
                style={{
                  padding: '0.55rem 1rem',
                  borderRadius: '10px',
                  border: '1px solid rgba(124, 133, 255, 0.45)',
                  background: showStats ? 'rgba(91, 91, 214, 0.28)' : 'rgba(91, 91, 214, 0.12)',
                  color: 'inherit',
                  fontWeight: 600,
                  fontSize: '0.85rem',
                  cursor: history.length === 0 ? 'not-allowed' : 'pointer',
                  opacity: history.length === 0 ? 0.5 : 1
                }}
              >
                Calcular
              </button>
              <button
                type="button"
                onClick={() => { setHistory([]); setShowStats(false); }}
                disabled={history.length === 0}
                style={{
                  padding: '0.55rem 1rem',
                  borderRadius: '10px',
                  border: '1px solid rgba(239, 68, 68, 0.45)',
                  background: 'rgba(239, 68, 68, 0.12)',
                  color: '#f87171',
                  fontWeight: 600,
                  fontSize: '0.85rem',
                  cursor: history.length === 0 ? 'not-allowed' : 'pointer',
                  opacity: history.length === 0 ? 0.5 : 1
                }}
              >
                Borrar
              </button>
              <button
              type="button"
              className="btn"
              onClick={handleExportExcel}
              disabled={history.length === 0}
            >
              {t.exportBtn}
            </button>
            </div>
          </div>

          <div className="tabla-contenedor">
            {showStats && computedStats && (
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            gap: '0.9rem',
            padding: '1rem',
            marginBottom: '1rem',
            borderRadius: '12px',
            background: 'rgba(91, 91, 214, 0.08)',
            border: '1px solid rgba(124, 133, 255, 0.25)'
          }}>
            <div>
              <div style={{ fontSize: '0.72rem', opacity: 0.7, textTransform: 'uppercase' }}>Muestras analizadas</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>{computedStats.total}</div>
            </div>
            <div>
              <div style={{ fontSize: '0.72rem', opacity: 0.7, textTransform: 'uppercase' }}>Confianza promedio</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>{computedStats.avgConf}%</div>
            </div>
            <div>
              <div style={{ fontSize: '0.72rem', opacity: 0.7, textTransform: 'uppercase' }}>Latencia promedio</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>{computedStats.avgLat} s</div>
            </div>
            <div>
              <div style={{ fontSize: '0.72rem', opacity: 0.7, textTransform: 'uppercase' }}>Sujeto predominante</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>{computedStats.topId}</div>
            </div>
          </div>
        )}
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
                      <td className="num">{item.latenciaSeg.toFixed(3)} s</td>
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