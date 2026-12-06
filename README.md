# GIT - Personal Desktop AI

GIT is a Windows-first desktop voice assistant built with Electron, React, Gemini, Web Speech APIs, and preserved visual components.

## Features

- Premium liquid-glass interface with an animated agent orb
- First-run setup wizard with a saved, encrypted Gemini API key
- Clear, per-action approval for sensitive computer and screen access
- Voice recognition and browser speech synthesis
- Inline text composer alongside voice input
- Google Gemini text and JSON action responses
- User-approved, one-time screen-image analysis with Gemini ([inline image input](https://ai.google.dev/gemini-api/docs/image-understanding))
- Direct Windows master-volume control via Core Audio ([Microsoft API reference](https://learn.microsoft.com/en-us/windows/win32/api/endpointvolume/nn-endpointvolume-iaudioendpointvolume))
- API-key encryption through Electron `safeStorage`
- Local voice enrollment summary stored in browser local storage
- Recent-file viewer
- Open, launch, clipboard, and volume controls
- Explicit confirmation for PowerShell commands
- Windows NSIS installer
- Local memory, audit log, and memory controls
- Recent conversation context shown in the local memory panel
- Approved screen-source capture
- Windows system information
- Approved mouse and keyboard automation

## Requirements

- Windows 10/11 (x64 or ARM64)
- Node.js 20+
- A Google Gemini API key
- Microphone permission
- Internet access for Gemini and browser voice services

## Development

```bash
npm install
npm run dev
```

On first launch, enter the Gemini API key in the setup screen. GIT saves it once in Electron user data using the operating system's secure storage; later launches do not ask for it again. On Linux, configure GNOME Keyring or KWallet before saving a key. The app will not fall back to plaintext or Base64 storage.

## Build

```bash
npm run build
npm run dist
```

Windows builds are created for both x64 and ARM64:

- `release/GIT-Setup-<version>-x64.exe`
- `release/GIT-Setup-<version>-arm64.exe`

Use the installer matching the Windows device architecture. It creates Start Menu and desktop shortcuts.

## Security

- Raw voice recordings are not sent to the cloud by the enrollment implementation.
- Voice enrollment uses an MVP local spectral summary, not a production biometric model.
- Gemini receives text prompts, and screen images only after a separate confirmation.
- API keys are sent to Gemini in the `x-goog-api-key` request header, not in request URLs.
- Mouse and keyboard actions require confirmation.
- Screen capture and sending an image to Gemini require separate confirmations; GIT does not store captured images.
- System and memory events are written to the local Electron user-data directory.
- Application launching is restricted to an allowlist.
- PowerShell commands require confirmation and destructive commands are blocked.
- No face recognition is implemented.

## Tests

```bash
npm test
npm run build
```

## Known limitations

- Speaker recognition is an MVP fingerprint and does not yet gate every sensitive action.
- Cloud STT/TTS availability depends on browser and OS voice support.
- Windows Core Audio volume control is implemented but should be verified on a physical Windows device.
- Screen analysis and mouse/keyboard automation are available only after explicit, per-action user approval; Windows testing is still required.
- Voice wake-word is not implemented.