<div align="center">

<img src="public/assets/LogoUPT.png" alt="Universidad Politécnica de Tulancingo" height="84" />

<h1>Biometria Web</h1>

<p>Reconocimiento biométrico de palma en espectro infrarrojo cercano (NIR), en el navegador y en la nube.</p>

<p>Misael Lechuga,<br/>
Laboratorio de Visión Computacional · Universidad Politécnica de Tulancingo</p>

</div>

---

Reconocimiento biométrico de palma en espectro infrarrojo cercano (NIR) mediante
Transformada Wavelet Discreta (DWT) y clasificación neuronal. Subes una imagen
(TIF, PNG o JPG) o capturas desde cámara web, el sistema extrae características
y devuelve la **identidad predicha**, su **confianza (Softmax)** y la
**latencia**.

Es la versión web del sistema biométrico del Laboratorio de Visión
Computacional de la UPT. El frontend corre en Vercel (`biometria.lvcupt.cloud`)
y el modelo de inferencia se sirve mediante un microservicio FastAPI en Docker
(`biometria-api.onrender.com`).

## Qué hace

- Carga de imágenes TIF / TIFF, PNG y JPG, además de captura directa con cámara web.
- Vista previa automática de archivos TIF / TIFF convertidos a PNG de `128×128 px` mediante `/preview`.
- Normalización de entrada a `128×128` en escala de grises y extracción de 89 características mediante Wavelet DWT (Nivel 2).
- Inferencia biométrica mediante `modelo_biometria.joblib` con identidad predicha, confianza (Softmax), latencia y origen (`API` / local).
- Historial de análisis en la sesión, interfaz bilingüe (ES / EN) y cambio de tema claro y oscuro.

## El modelo

La inferencia se expone en `backend/main.py` sobre el modelo serializado en
`backend/modelo_biometria.joblib`:

| Etapa | Operación | Salida |
|---|---|---|
| entrada | imagen NIR normalizada en escala de grises | 128×128×1 |
| wavelet | Transformada Wavelet Discreta 2D (DWT · Nivel 2) | subbandas multiescala |
| características | descriptores espectrales y estadísticos | 89 características |
| clasificador | modelo supervisado (`modelo_biometria.joblib`) | identidad + confianza Softmax |

### Rendimiento

Sobre validación cruzada del modelo entrenado en el laboratorio:

| Métrica | Valor |
|---|---|
| Características de entrada | 89 |
| Precisión de validación cruzada (`cvAccuracy`) | 0.8171 (81.71 %) |
| Latencia de inferencia en la nube | ~0.27 s por imagen |

## Uso

Requiere Node 22 o superior para el frontend y Python 3.12 (o Docker) para el backend.

```bash
npm install
npm run dev      # servidor de desarrollo del frontend
npm run build    # compila a dist/
npm run preview  # sirve lo compilado
```

### Configuración

Define las variables de entorno en `.env.local` (en desarrollo) y en Vercel
en *Settings → Environment Variables*:

```env
VITE_API_URL=[https://biometria-api.onrender.com](https://biometria-api.onrender.com)
VITE_SSO_COOKIE_DOMAIN=.lvcupt.cloud
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

### Acceso

El sitio pide una sesión iniciada con las mismas cuentas que el sitio
principal; sin ella no se monta la aplicación y solo aparece la pantalla de
acceso con un enlace de vuelta.

La sesión se comparte entre subdominios de `lvcupt.cloud` con una cookie: al
iniciar sesión, el registro que guarda Firebase se publica en una cookie del
dominio padre, y los demás subdominios lo devuelven a su almacenamiento local
antes de inicializar Auth. Basta con entrar una vez en cualquiera de ellos.

En Vercel hay que definir `VITE_SSO_COOKIE_DOMAIN=.lvcupt.cloud`. En local se
deja vacío: una cookie sin dominio vale para `localhost` en cualquier puerto.

## Backend y endpoints

El microservicio en FastAPI se empaqueta con Docker en `backend/`:

```
backend/Dockerfile                 imagen base python:3.12-slim y arranque con uvicorn
backend/main.py                    endpoints /health, /preview, /predict y /predict-features
backend/modelo_biometria.joblib    modelo biométrico entrenado y serializado
backend/requirements.txt           dependencias de Python del servicio
```

| Endpoint | Método | Para qué |
|---|---|---|
| `/health` | `GET` | Devuelve estado del servicio, `modeloCargado`, `numFeatures` y `cvAccuracy` |
| `/preview` | `POST` | Convierte imágenes `.tif` / `.tiff` a PNG base64 de `128×128` para el visor |
| `/predict` | `POST` | Aplica Wavelet DWT y devuelve la identidad predicha y confianza de la imagen |
| `/predict-features` | `POST` | Ejecuta inferencia directa a partir de un vector de 89 características |

```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

## Estructura

```
backend/
  Dockerfile                 contenedor de inferencia en Python
  main.py                    API REST FastAPI (DWT, /preview, /predict, /health)
  modelo_biometria.joblib    modelo entrenado de reconocimiento biométrico
  requirements.txt           dependencias Python (FastAPI, PyWavelets, scikit-learn, Pillow)
public/
  assets/                    logotipos institucionales (LogoUPT.png, lvc-upt.png, lvc-upt-dark.png)
src/
  App.tsx                    interfaz principal, visor óptico, cámara web e historial
  main.tsx                   punto de entrada de React
```

## Créditos

Desarrollado para el Laboratorio de Visión Computacional de la Universidad
Politécnica de Tulancingo (UPT), Tulancingo, Hidalgo. Diseño de interfaz
alineado con el ecosistema web de `lvcupt.cloud`.

<div align="center">
<br/>
<img src="public/assets/lvc-upt.png" alt="LVC UPT" height="72" />
</div>