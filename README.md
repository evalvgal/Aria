# 🤖 Assistent Virtual 3D — Aria

> Avatars inclosos a `assets/avatars/`: home (AvatarSDK) i dona (Avaturn), extrets de [TalkingHead](https://github.com/met4citizen/TalkingHead). **Només per a ús no comercial.**

Assistent virtual en **3D de cos complet**, conversacional i **multilingüe automàtic**:
respon sempre en l'idioma en què se li parla, incloent-hi canvis d'idioma a mitja conversa.
Expressiu amb gestos, expressions facials (blendshapes ARKit) i veu.

Construït amb **HTML5 + CSS + JavaScript pur** (sense frameworks ni build), seguint el
patró **MVC**. Pensat per publicar-se a **GitHub Pages**.

![MVC](https://img.shields.io/badge/patr%C3%B3-MVC-blue) ![GitHub Pages](https://img.shields.io/badge/deploy-GitHub%20Pages-black)

---

## ✨ Funcionalitats

| Funció | Detall |
|---|---|
| 🗣️ Conversa per veu contínua | Reconeixement contínu (Web Speech API), com una conversa real |
| 🌐 Multilingüe automàtic | L'IA detecta l'idioma de cada missatge i respon en el mateix idioma (català, castellà, anglès, francès, aleatori…) |
| 🧠 IA gratuïta | Google Gemini o OpenRouter (només models gratuïts al selector), clau API de l'usuari, sense servidor |
| 🧍 Avatar 3D realista | Selector 👨 Home / 👩 Dona / 🔗 Enllaç propi (VRM o GLB amb blendshapes ARKit) |
| 😊 Expressivitat | 7 emocions, parpelleig, gestos de cap, braços i avantbraços, i llavis que segueixen el text (visemes) |
| 🔊 Veu | Desplegable de veus (⚡ = local, sol respondre abans); el text es llegeix per frases perquè comenci a sonar abans |
| 📱 Web responsive | Mòbils, tauletes, PC, MacBook i pissarres digitals, en vertical i apaïsat |
| 🧠 Selector de model | A la benvinguda, a la barra superior (Avatar · Idioma · Veu · Model · ⚙️) i a Configuració |
| ⌨️ Fallback de teclat | També pots escriure-li si no tens micròfon |

## 🚀 Provar en local

Cal servir-lo amb un servidor estàtic (per ES modules):

```bash
# qualsevol d'aquestes:
npx serve -l 8000 .
python3 -m http.server 8000
```

Obre `http://localhost:8000` amb **Chrome o Edge** (el reconeixement de veu de Web Speech
API només funciona bé a Chrome/Edge). Enganxa la teva clau API gratuïta: l'app detecta si és de Gemini o d'OpenRouter,
comprova els models gratuïts i, quan acaba, pots triar-ne un i prémer **Començar a conversar**.

### Si no tens Python ni npx

N'hi ha prou amb instal·lar **Python** (no cal Node.js). Necessites connexió per descarregar-lo.

### <img src="https://commons.wikimedia.org/wiki/Special:FilePath/Windows_logo_-_2021.svg" width="24" alt="Logotip de Windows"> Instal·lació amb Windows 10/11

1. Instal·la **Python Install Manager** des de la Microsoft Store o des de [python.org/downloads](https://www.python.org/downloads/).
2. Obre una finestra nova de **PowerShell** i escriu `python --version`. La primera vegada pot descarregar Python i fer-te alguna pregunta.
3. Descomprimeix el projecte, obre la carpeta `virtual-assistant-3d` amb l'Explorador, fes clic dret en un espai buit i tria **Obre al Terminal** (a Windows 10: escriu `powershell` a la barra d'adreces i prem Retorn).
4. Executa `python -m http.server 8000`.
5. Obre `http://localhost:8000` amb Chrome o Edge.

### <img src="https://commons.wikimedia.org/wiki/Special:FilePath/Apple_logo_black.svg" width="20" alt="Logotip d'Apple"> Instal·lació amb macOS

1. Descarrega l'instal·lador per a macOS des de [python.org/downloads](https://www.python.org/downloads/), obre el fitxer `.pkg` i segueix els passos.
2. Obre **Terminal** (Cmd + Espai, escriu `Terminal`) i comprova-ho amb `python3 --version`.
3. Escriu `cd ` (amb un espai), arrossega la carpeta `virtual-assistant-3d` a la finestra i prem Retorn.
4. Executa `python3 -m http.server 8000`.
5. Obre `http://localhost:8000` amb Chrome o Edge.

Per aturar el servidor, prem **Ctrl + C**. Mentre el facis servir, deixa la finestra oberta.

## ☁️ Publicar a GitHub Pages

1. Crea un repositori nou a GitHub i puja-hi tot el contingut d'aquesta carpeta:

   ```bash
   git init
   git add .
   git commit -m "Assistent virtual 3D"
   git branch -M main
   git remote add origin https://github.com/<EL-TA-USUARI>/<EL-TA-REPO>.git
   git push -u origin main
   ```

2. A GitHub: **Settings → Pages → Source: Deploy from a branch → Branch: `main` / root → Save**.
3. En un minut tindràs l'assistent a `https://<usuari>.github.io/<repo>/`.

> GitHub Pages serveix per HTTPS, requisit obligatori per al micròfon — funciona directament.

## 🏗️ Arquitectura (MVC)

```
js/
├── main.js                      # Bootstrap + injecció de dependències
├── versio.js                    # versió i autora
├── models/                      # ─── MODEL: estat de l'aplicació ───
│   ├── SettingsModel.js         #   configuració persistent (localStorage)
│   ├── QuotaError.js            #   interpretació dels errors 429
│   ├── FreeModels.js            #   quins models són gratuïts + resultat desat
│   ├── ConversationModel.js     #   historial, estat conversacional, idioma
│   └── AvatarModel.js           #   estat expressiu (emoció, escoltant, parlant)
├── views/                       # ─── VISTA: presentació ───
│   ├── SceneView.js             #   escena Three.js: avatar, expressions, gestos, lipsync
│   ├── Scenery.js               #   paisatge 3D: cel, sol, núvols, camp, ocells, papallones
│   ├── ChatView.js              #   missatges, subtítols, indicador d'estat
│   └── SettingsView.js          #   diàlegs de configuració i benvinguda
├── controllers/                 # ─── CONTROLADOR: orquestració ───
│   └── ConversationController.js#   cicle escolta → IA → parla → reescolta
├── services/                    # infraestructura compartida
│   ├── AIService.js             #   Gemini / OpenRouter, detecció de models gratuïts, etiquetes
│   └── VoiceService.js          #   Web Speech API (STT + TTS)
└── utils/
    └── EventEmitter.js          #   pub/sub entre capes
```

**Principis**

- Els **models** no saben res del DOM ni de Three.js: publiquen esdeveniments.
- Les **vistes** no prenen decisions: reflecteixen l'estat dels models.
- El **controlador** és l'únic punt on serveis i models interaccionen.
- Cada capa és substituïble: canviar Gemini per un altre proveïdor és tocar només
  `AIService.js`; canviar la TTS (p. ex. per ElevenLabs) només `VoiceService.js`.

## 🔧 Personalitzar l'avatar

Al selector de la barra superior pots triar **Home** (`assets/avatars/home.glb`),
**Dona** (`assets/avatars/dona.glb`) o **Enllaç propi**, que fa servir l'URL de
**⚙️ Configuració → Avatar 3D**. La veu automàtica intenta encaixar amb el gènere
de l'avatar segons el nom de la veu; si no, tria-la al desplegable.

**Opció A — VRoid Studio (gratuït, anime/estilitzat):**
1. Descarrega [VRoid Studio](https://vroid.com/en/studio) i crea el teu avatar.
2. Exporta'l com a `.vrm`.
3. Puja el fitxer al teu repositori GitHub (o a qualsevol hosting amb CORS) i
   enganxa l'URL a **⚙️ Configuració → Avatar 3D**.

**Opció B — Avaturn (realista, des d'una selfie):**
1. Crea el teu avatar a [avaturn.me](https://avaturn.me).
2. Exporta en format `.vrm` (o GLB) i puja'l al repo.

**Opció C — GLB propi:** si ja tens un avatar `.glb` riggat amb blendshapes
ARKit (per exemple un GLB de ReadyPlayerMe descarregat abans del tancament),
també funciona: expressions i visemes es mapegen automàticament.

Amb VRM les expressions (`happy`, `sad`, `surprised`…), el parpelleig i els
visemes de la boca són estàndard — no cal configurar res.

## 🔑 Obtenir una clau API gratuïta

| Proveïdor | Enllaç | Nota |
|---|---|---|
| Google Gemini (recomanat) | https://aistudio.google.com/apikey | Capa gratuïta, sense facturació activada |
| OpenRouter | https://openrouter.ai/keys | Models amb sufix `:free` |

Les claus es guarden **al teu navegador** (localStorage); mai pugen a cap lloc
més que al proveïdor que triis.

## 🆓 Models gratuïts

El desplegable **Model** només mostra models gratuïts del proveïdor triat.

### Google Gemini

L'API de Google no informa del preu dels models i al codi no hi ha cap llista,
així que l'app ho comprova enviant una petició mínima a cada model:

| Resposta | Resultat |
|---|---|
| Correcta (200) | ✅ Gratuït |
| 429 amb límit 0 | ❌ No gratuït |
| 429 amb límit superior a 0 | ✅ Gratuït (quota esgotada ara) |
| Qualsevol altra, o més de 10 s sense resposta | ❔ Sense confirmar (conserva l'estat anterior, si en té) |

- **Quan es fa:** en introduir la clau a la benvinguda, en obrir ⚙️ sense cap comprovació recent d'aquella clau, o en
  prémer 🔄 (demana confirmació).
- **Quant dura:** el resultat es desa 7 dies al navegador.
- **On es veu:** a **📋 Models comprovats**, amb l'estat, el motiu i la descripció
  de cada model.
- **Quins es proven:** els models de text. Els d'imatge, àudio, embeddings i els
  àlies `-latest` queden fora.

> ⚠️ Només funciona amb un projecte **sense facturació**. Amb facturació, els models
> de pagament també responen i les peticions de prova es poden cobrar. La
> comprovació automàtica s'atura si no veu cap límit 0 entre els primers models
> (com a màxim 5). No facis servir 🔄 si tens la facturació activada.

El model inicial, abans de la primera comprovació, és `gemini-helium`.

### OpenRouter

Es mostren els models `:free` amb preu 0 i el router `openrouter/free` (per defecte).

## 🚦 Errors 429

| Missatge | Com es detecta |
|---|---|
| El model **no és gratuït** | Gemini: quota amb límit 0 |
| Gratuït, **RPD exhaurides** | Gemini: quota `PerDay`; OpenRouter: `free-models-per-day` |
| Gratuït, límit per minut | Gemini: quota `PerMinute`; OpenRouter: `free-models-per-min` |
| Proveïdor saturat | OpenRouter: límit *upstream* |
| Tipus no indicat | El proveïdor no dona prou informació |

A OpenRouter, un model de pagament sense saldo sol retornar un **402**, no un 429.

## 📱 Pantalles

En vertical (mòbil i tauleta) el xat va a baix; en apaïsat i escriptori, al lateral.
A pantalles grans (≥1920 px) el text s'amplia. El reconeixement de veu depèn del
navegador; si no n'hi ha, sempre es pot escriure.

## 🏷️ Versió

**v1.0.0-Alpha.1** — Eva Valverde Galcerán (definit a `js/versio.js`).

## ⚠️ Conegudes / limitations

- El reconeixement de veu de Web Speech API requereix **Chrome/Edge** i connexió.
- El lip-sync és pseudo-realista (visemes calculats a partir del text, sincronització aproximada), no
  àudio-analític: la Web Speech API no exposa l'àudio de la síntesi.
- Compte amb els límits del pla gratuït de cada proveïdor (errors 429). La
  comprovació de models de Gemini també gasta quota.
- Al nivell gratuït de Gemini, Google pot fer servir les converses per millorar
  els seus productes: no hi posis dades confidencials.
- La detecció depèn del format dels errors de Google; si canvia, cal ajustar
  `AIService.js`.

## 📄 Llicència

El codi és MIT. Els avatars inclosos (AvatarSDK i Avaturn) **no** ho són: només es
poden fer servir sense finalitat comercial. Els avatars o animacions que hi pengis
conserven la seva pròpia llicència.
