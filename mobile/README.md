# Upkeeper Scanner (app Android)

App nativo (Expo / React Native) para escanear cartas de Magic, ver a coleção e montar decks. Não
joga: a mesa virtual fica no site. Usa o mesmo backend do site
(`https://choose-at-random.onrender.com`) e reaproveita código do site em `frontend/src/lib`
(deckbuilder, nomes e edições do Scryfall, identificação da carta lida), importado como `@site/...`.

- **Leitura das cartas:** a câmera (expo-camera) tira fotos sem som; o ML Kit do Google lê o texto
  no próprio celular (`src/lib/read.ts`) e a foto é apagada na hora. A edição exata vem de
  `@site/scan/identify`, a mesma do scanner do site.
- **Login:** o mesmo do site, com a `auth_key` derivada da senha no celular (`src/lib/keys.ts`,
  PBKDF2 nativo pelo react-native-quick-crypto). Contas criadas pelo Google ou Discord precisam de
  uma senha (pelo "Esqueci a senha" do site).
- **Dados no aparelho:** `localStorage` do expo-sqlite (lista escaneada, rascunhos de deck, ajustes)
  e o token no SecureStore.

## Rodar e compilar

Precisa do Android Studio (SDK e o Java que vem com ele). No PowerShell, dentro de `mobile/`:

```powershell
npm install
npx expo prebuild --platform android --clean
```

No Windows, o caminho do projeto é longo demais para o CMake 3.22.1 que vem no SDK (o ninja dele não
aceita mais de 260 caracteres). Instale o CMake 3.31.6 pelo SDK Manager (SDK Tools, "Show Package
Details") e, depois de cada `prebuild`, crie `android/local.properties` com:

```
sdk.dir=C:/Users/<você>/AppData/Local/Android/Sdk
cmake.dir=C:/Users/<você>/AppData/Local/Android/Sdk/cmake/3.31.6
```

APK de teste (assinado com a chave de debug, instala em qualquer Android). Com pouca memória livre,
o `--max-workers=4` evita que o Gradle trave:

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
cd android
.\gradlew assembleRelease "-PreactNativeArchitectures=arm64-v8a,armeabi-v7a" --max-workers=4
```

O arquivo sai em `android/app/build/outputs/apk/release/app-release.apk`.

Durante o desenvolvimento, `npx expo run:android` instala no emulador ou no celular ligado por USB
e recarrega o código ao salvar.

A pasta `android/` é gerada (não vai para o git): mudanças nativas entram pelo `app.json`.
