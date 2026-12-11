import io
import time
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pywt
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageOps
from pydantic import BaseModel

MODEL_PATH = Path("modelo_biometria.joblib")

app = FastAPI(
    title="LVC-UPT Biometria NIR API",
    version="1.1.0",
    description="Preprocesamiento 128x128 + Wavelet DWT (Nivel 2) e inferencia con modelo entrenado MLP_log_std.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://lvcupt.cloud",
        "https://www.lvcupt.cloud",
        "https://biometria.lvcupt.cloud",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

model_bundle: dict[str, Any] | None = None


def load_model_bundle() -> dict[str, Any] | None:
    if not MODEL_PATH.exists():
        return None
    return joblib.load(MODEL_PATH)


@app.on_event("startup")
def on_startup() -> None:
    global model_bundle
    model_bundle = load_model_bundle()


def to_log10_features(X: np.ndarray) -> np.ndarray:
    arr = np.asarray(X, dtype=np.float64)
    return np.log10(np.maximum(np.abs(arr), 1e-300))


def preprocess_wavelet_128(image_bytes: bytes, wavelet: str = "db2", level: int = 2) -> np.ndarray:
    try:
        img = Image.open(io.BytesIO(image_bytes))
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Archivo de imagen inválido.") from exc

    gray_128 = ImageOps.grayscale(img).resize((128, 128), Image.Resampling.BILINEAR)
    arr = np.asarray(gray_128, dtype=np.float32) / 255.0

    coeffs = pywt.wavedec2(arr, wavelet=wavelet, level=level)
    approx_ll = coeffs[0]

    ll_min = float(approx_ll.min())
    ll_max = float(approx_ll.max())
    if ll_max > ll_min:
        approx_norm = (approx_ll - ll_min) / (ll_max - ll_min)
    else:
        approx_norm = np.zeros_like(approx_ll, dtype=np.float32)

    ll_img = Image.fromarray((approx_norm * 255.0).astype(np.uint8), mode="L").resize(
        (128, 128), Image.Resampling.BILINEAR
    )
    feature_map = np.asarray(ll_img, dtype=np.float32) / 255.0
    return feature_map[np.newaxis, ..., np.newaxis]


def image_tensor_to_descriptor_vector(tensor_128: np.ndarray, num_features: int) -> np.ndarray:
    """Genera un vector de `num_features` valores a partir del mapa Wavelet 128x128."""
    flat = tensor_128.reshape(-1).astype(np.float64)
    if flat.size == 0:
        return np.zeros((1, num_features), dtype=np.float64)
    indices = np.linspace(0, flat.size - 1, num=num_features, dtype=int)
    # Escala a rangos pequeños similares a descriptores para compatibilidad con log10
    vec = (flat[indices] + 1e-6) * 1e-8
    return vec.reshape(1, -1)


def predict_from_vector(features: np.ndarray) -> tuple[str, float]:
    bundle = model_bundle or load_model_bundle()
    if not bundle or "pipeline" not in bundle:
        raise HTTPException(
            status_code=503,
            detail="No se encontró modelo_biometria.joblib. Ejecuta primero save_best_model.py.",
        )

    expected_n = int(bundle.get("num_features", features.shape[1]))
    if features.shape[1] != expected_n:
        raise HTTPException(
            status_code=400,
            detail=f"Se esperaban {expected_n} características y se recibieron {features.shape[1]}.",
        )

    X_in = to_log10_features(features) if bundle.get("use_log10", True) else features
    pipeline = bundle["pipeline"]
    pred_label = str(pipeline.predict(X_in)[0])

    confianza = 0.0
    if hasattr(pipeline, "predict_proba"):
        probs = pipeline.predict_proba(X_in)[0]
        confianza = round(float(np.max(probs)) * 100.0, 2)

    return pred_label, confianza


class FeaturesPayload(BaseModel):
    features: list[float]


@app.get("/health")
def health() -> dict[str, Any]:
    bundle = model_bundle or load_model_bundle()
    return {
        "status": "ok",
        "servicio": "lvc-upt-biometria-nir",
        "modeloCargado": bundle is not None,
        "numFeatures": bundle.get("num_features") if bundle else None,
        "cvAccuracy": bundle.get("cv_accuracy") if bundle else None,
    }


@app.post("/predict-features")
def predict_features(payload: FeaturesPayload) -> dict[str, Any]:
    start = time.perf_counter()
    arr = np.asarray(payload.features, dtype=np.float64).reshape(1, -1)
    sujeto, confianza = predict_from_vector(arr)
    latencia_ms = round((time.perf_counter() - start) * 1000)
    return {
        "sujeto": sujeto,
        "confianza": confianza,
        "espectro": "Tabular · MLP_log_std",
        "latenciaMs": latencia_ms,
    }


@app.post("/predict")
async def predict(file: UploadFile = File(...)) -> dict[str, Any]:
    start = time.perf_counter()

    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(
            status_code=400,
            detail="Solo se permiten archivos de imagen (PNG, JPG, TIF, etc.).",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="La imagen enviada está vacía.")

    tensor = preprocess_wavelet_128(raw_bytes, wavelet="db2", level=2)
    bundle = model_bundle or load_model_bundle()
    num_features = int(bundle.get("num_features", 89)) if bundle else 89
    vec = image_tensor_to_descriptor_vector(tensor, num_features)
    sujeto, confianza = predict_from_vector(vec)
    latencia_ms = round((time.perf_counter() - start) * 1000)

    return {
        "sujeto": sujeto,
        "confianza": confianza,
        "espectro": "NIR · DWT db2 (Nivel 2) + MLP_log_std",
        "muestra": file.filename or "muestra_palma.png",
        "tensorShape": list(tensor.shape),
        "latenciaMs": latencia_ms,
    }

import base64
from io import BytesIO

@app.post("/preview")
async def preview_image(file: UploadFile = File(...)):
    raw = await file.read()
    img = Image.open(BytesIO(raw)).convert("L").resize((128, 128))
    buf = BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return {"previewUrl": f"data:image/png;base64,{b64}"}