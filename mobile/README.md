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

## Desenvolver com recarga ao vivo

Para mexer nas telas não precisa gerar o APK de release a cada mudança. Instale uma vez o APK de
**debug**, que busca o código JavaScript no Metro (o servidor do Expo no computador). Cada arquivo
salvo aparece no celular em poucos segundos.

1. Gere o APK de debug (só precisa de novo quando mudar o `app.json` ou entrar um pacote nativo).
   Com `-PreactNativeArchitectures` só para o aparelho que vai usar, o build fica bem mais curto:
   `x86_64` para o emulador, `arm64-v8a` para celulares.

   ```powershell
   $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
   cd android
   .\gradlew assembleDebug "-PreactNativeArchitectures=arm64-v8a" --max-workers=4
   ```

   Sai em `android/app/build/outputs/apk/debug/app-debug.apk`.

2. Instale no celular ligado por USB (com a depuração USB ativada) ou no emulador:

   ```powershell
   adb install -r android\app\build\outputs\apk\debug\app-debug.apk
   ```

3. Deixe o Metro rodando em `mobile/`:

   ```powershell
   npx expo start
   ```

4. Ligue o app ao Metro:
   - **Celular por USB:** `adb reverse tcp:8081 tcp:8081` e abra o app.
   - **Emulador:** abre direto (ele enxerga o computador em `10.0.2.2:8081`).
   - **Celular pelo Wi-Fi:** sacuda o celular (ou `adb shell input keyevent 82`), Settings, "Debug
     server host & port" e digite `IP-do-computador:8081` (mesma rede).

Se a porta 8081 estiver ocupada, use `npx expo start --port 8082` e troque o 8081 acima por 8082
(no emulador, pelo mesmo "Debug server host & port", com `10.0.2.2:8082`).

No Android 17 o APK de debug pede "dispositivos próximos" (é o acesso à rede local para achar o
Metro); o de release não pede. Com o app aberto, `r` no terminal do Metro recarrega tudo e o menu de
desenvolvimento (sacudir) mostra erros e o inspetor de elementos.

O APK de release continua sendo o que se distribui: ele leva o código dentro e não precisa do Metro.

A pasta `android/` é gerada (não vai para o git): mudanças nativas entram pelo `app.json`.
