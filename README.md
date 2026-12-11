# Módulo de Reconocimiento Biométrico — LVC UPT

Plataforma web para la identificación biométrica de sujetos mediante una **Red Neuronal Convolucional (CNN)** entrenada en PyTorch sobre muestras normalizadas a **128×128 px** en escala de grises.

## Arquitectura del Sistema
- **Frontend:** React + TypeScript + Vite (`src/App.tsx`), con soporte bilingüe (ES/EN), tema claro/oscuro, captura por archivo o cámara web y autenticación SSO/Firebase.
- **Backend:** FastAPI + PyTorch (`backend/main.py`) con la CNN de 3 bloques (`Conv2d [8, 16, 32] + BatchNorm + ReLU + MaxPool`).
- **Entrenamiento:** `backend/train_cnn.py` compatible con bases de datos organizadas por carpetas de sujeto (`UPHK`, `UPT`, `CASIA`, `VPD`).
