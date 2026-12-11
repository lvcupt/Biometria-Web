import os
import io
import json
import time
import numpy as np
import torch
import torch.nn.functional as F
from torchvision import transforms
from PIL import Image, ImageOps
from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from train_cnn import BiometriaCNN

app = FastAPI(title="API Reconocimiento Biométrico - LVC UPT")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "modelo_biometria.pth")
CLASSES_PATH = os.path.join(BASE_DIR, "clases_biometria.json")
device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

if os.path.exists(CLASSES_PATH):
    with open(CLASSES_PATH, "r", encoding="utf-8") as f:
        CLASSES = json.load(f)
else:
    CLASSES = [f"SUJ-{i:03d}" for i in range(1, 501)]

model = BiometriaCNN(len(CLASSES)).to(device)
if os.path.exists(MODEL_PATH):
    model.load_state_dict(torch.load(MODEL_PATH, map_location=device))
    model.eval()
    MODEL_LOADED = True
else:
    MODEL_LOADED = False

def load_any_image(raw_bytes: bytes) -> Image.Image:
    """Abre TIF (8/16-bit), BMP, PGM, PNG, JPG, WEBP y lo normaliza a 8-bit."""
    img = Image.open(io.BytesIO(raw_bytes))
    arr = np.array(img)
    if arr.dtype != np.uint8:
        arr_min, arr_max = float(arr.min()), float(arr.max())
        if arr_max > arr_min:
            arr = ((arr - arr_min) / (arr_max - arr_min) * 255.0).astype(np.uint8)
        else:
            arr = np.zeros_like(arr, dtype=np.uint8)
        img = Image.fromarray(arr)
    return img

transform = transforms.Compose([
    transforms.Grayscale(num_output_channels=1),
    transforms.Resize((128, 128)),
    transforms.ToTensor(),
])

@app.get("/")
@app.get("/health")
def health():
    return {
        "status": "ok",
        "model_loaded": MODEL_LOADED,
        "architecture": "CNN-3Block-128x128",
        "num_classes": len(CLASSES)
    }

@app.post("/preview")
@app.post("/api/preview")
async def preview(file: UploadFile = File(...)):
    try:
        contents = await file.read()
        img = load_any_image(contents)
        if img.mode not in ("RGB", "RGBA", "L"):
            img = img.convert("L")
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return Response(content=buf.getvalue(), media_type="image/png")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"No se pudo generar vista previa: {e}")

@app.post("/predict")
@app.post("/api/predict")
async def predict(file: UploadFile = File(...)):
    start_time = time.perf_counter()
    try:
        contents = await file.read()
        image = load_any_image(contents)
        gray = ImageOps.equalize(image.convert("L"))
        tensor = transform(gray).unsqueeze(0).to(device)

        with torch.no_grad():
            logits = model(tensor)
            # Calibración por temperatura (T=2.5) para evitar saturación artificial al 100.00%
            probs = F.softmax(logits / 2.5, dim=1)
            conf, idx = torch.max(probs, 1)

        elapsed = time.perf_counter() - start_time
        raw_label = CLASSES[idx.item()]
        confidence_pct = round(conf.item() * 100, 2)

        # Si la confianza calibrada es muy baja (< 45%), marcar como sujeto no reconocido
        if confidence_pct < 45.0:
            display_id = "Desconocido"
        else:
            display_id = f"ID-{raw_label}"

        return {
            "identity": display_id,
            "subject": display_id,
            "class_id": raw_label,
            "confidence": confidence_pct,
            "confidence_text": f"{confidence_pct:.2f}%",
            "latency": round(elapsed, 4),
            "latency_text": f"{elapsed:.3f} s",
            "model": "CNN (128x128 Grayscale)"
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
