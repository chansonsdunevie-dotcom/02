# 🎵 LRC Lyrics Video Maker — version Android

Portage du projet Electron/Windows d'origine vers Android, via **Capacitor**
(l'interface web — HTML/CSS/JS, Canvas, parsing LRC, waveform — est réutilisée
quasiment à l'identique) et **FFmpeg-Kit** pour Android (équivalent mobile de
FFmpeg, qui remplace `fluent-ffmpeg` + `ffmpeg-static`).

## ⚠️ Important : je ne peux pas te donner le `.apk` directement

Je n'ai pas d'accès Internet ni de SDK Android dans mon environnement de
travail, donc je ne peux pas compiler ce projet moi-même. Ce que je t'ai
préparé, c'est **tout le code source prêt à compiler** — il te reste une
étape simple pour obtenir le fichier `.apk` réel. Deux options, choisis celle
qui te convient :

---

## ✅ Option A — Compilation automatique dans le cloud (aucune installation)

1. Crée un compte gratuit sur [github.com](https://github.com) si tu n'en as pas.
2. Crée un nouveau **repository** (public ou privé, peu importe) et mets-y
   tout le contenu de ce dossier (glisser-déposer sur l'interface web GitHub,
   ou `git push`).
3. Va dans l'onglet **Actions** du repository : un workflow nommé
   **"Build APK"** se lance automatiquement.
4. Une fois terminé (2-5 minutes), clique sur le run terminé, puis en bas de
   la page sur **"lrc-lyrics-video-maker-debug-apk"** pour télécharger le
   `.apk`.
5. Transfère ce fichier sur ton téléphone Android et installe-le (il faudra
   autoriser "Sources inconnues" dans les paramètres Android au premier
   lancement).

C'est la méthode la plus simple : pas d'installation sur ton ordinateur.

---

## ✅ Option B — Compilation locale avec Android Studio

1. Installe [Android Studio](https://developer.android.com/studio) (gratuit).
2. Installe [Node.js](https://nodejs.org/) (LTS) si ce n'est pas déjà fait.
3. Dans un terminal, à la racine de ce dossier :
   ```bash
   npm install
   ```
4. Ouvre le dossier `android/` avec Android Studio (`File > Open`).
5. Laisse Android Studio synchroniser le projet (il téléchargera Gradle et
   les dépendances automatiquement — la première fois peut prendre plusieurs
   minutes). S'il propose de régénérer le "Gradle Wrapper", accepte.
6. Menu **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
7. Le fichier `.apk` se trouve ensuite dans
   `android/app/build/outputs/apk/debug/app-debug.apk`.

---

## 🎯 Ce qui a été porté

| Fonction (version Windows) | Équivalent Android |
|---|---|
| Fenêtre Electron + UI HTML/CSS/JS | Même UI, chargée dans une WebView Capacitor |
| Sélection de fichiers (`dialog.showOpenDialog`) | Sélecteur de fichiers système Android (Storage Access Framework) |
| `fluent-ffmpeg` + `ffmpeg-static` (rendu vidéo) | `ffmpeg-kit-android` (même logique de filtres/overlays) |
| Enregistrement du fichier exporté | Écriture dans le stockage privé de l'app puis copie automatique dans **Films/LRC Lyrics Video Maker** (visible dans la Galerie / l'app Fichiers) |
| Parsing LRC, waveform, détection de note, aperçu Canvas | Code JS quasi inchangé (pur navigateur, aucune dépendance Node) |

## 📁 Structure du projet

```
├── android/              Projet natif Android (Capacitor)
│   └── app/src/main/java/.../NativeBridgePlugin.java   ← pont natif (FFmpeg, fichiers)
├── www/                  Interface web réutilisée (HTML/CSS/JS)
├── .github/workflows/    Compilation automatique (Option A)
├── capacitor.config.json
└── package.json
```

## 🐞 Limitations connues de ce premier portage

- L'export vidéo peut être plus lent sur mobile que sur PC selon le
  téléphone (dépend du processeur).
- Les polices personnalisées (.otf/.ttf) et le fond vidéo/image fonctionnent,
  mais n'ont pas pu être testés sur un appareil physique de mon côté (pas
  d'environnement Android disponible ici) — si tu rencontres un bug précis
  après compilation, décris-le-moi et je corrigerai le code source.
