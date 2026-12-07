# Garajım: Fantasy Lab

An isolated experimental Android app built from the Garajım repository's Capacitor stack. The production app is not imported into or modified by this target.

## First experience: Ghost Garage / Nightshift

- Switch between four distinct reality layers: Nocturne, Neon District, Orbital Service, and Salt Mirage.
- Wake the Afterimage prototype, inspect its archive note, and rotate its holographic display.
- Enter Redline Dreams, a clearly labeled visual driving simulation with touch and keyboard steering.
- Enable a locally synthesized ambient soundscape. No audio, imagery, font, or vehicle data is downloaded.
- Run fully offline after installation.

Vehicle telemetry and driving are fictional visual effects. They do not read sensors or represent real vehicle behavior.

## Build a debug APK

From this directory:

```sh
npm install --no-audit --no-fund
npx cap add android
npx cap sync android
cd android
./gradlew assembleDebug
```

The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. It uses the separate application ID `com.garajim.fantasylab`, so it can be installed beside the regular Garajım APK.

The root `.github/workflows/fantasy-lab-apk.yml` workflow builds and uploads the debug APK when this directory changes on the Fantasy Lab branch.

