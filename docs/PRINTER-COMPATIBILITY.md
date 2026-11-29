# Android browser printer compatibility checklist

## Target printer facts from the supplied listing

- Model label: JP80
- Thermal receipt printer
- Bluetooth and USB interfaces
- ESC/POS command family
- 79.5 ± 0.5 mm roll paper
- 72 mm printable width
- 512 dots per line
- 160 mm/s
- Automatic cutter (full or partial) according to the seller listing

The screenshot does **not** state whether Bluetooth is BLE GATT or Bluetooth Classic SPP/RFCOMM, and it does not provide the device service/characteristic UUIDs.

## TNBJO direct BLE implementation

TNBJO contains a browser-side BLE adapter in `src/printer.js`. It uses a **candidate** GATT profile documented by the open-source MIT SDK [BlumiBTPrinterSDK](https://github.com/renato-gallo/BlumiBTPrinterSDK), specifically its JP80H-UB profile:

- GATT service UUID: `49535343-fe7d-4ae5-8fa9-9fafd205e455`
- Writable characteristic UUID: `49535343-8841-43f4-a8d4-ecbe34729bb3`

This is a candidate profile for JP80H-UB. The supplied listing identifies only JP80, with no H-UB suffix. Do not assume every JP80 printer has this profile.

The app calls the real Web Bluetooth chooser, connects to GATT, locates the service and writable characteristic, and verifies that the characteristic can accept writes. Only then does it show the connected state. If the device is Classic SPP-only or exposes a different GATT profile, the lookup fails and the UI reports the failure. It does not send print bytes.

For a connected candidate profile, the app rasterizes the saved payment document at 512 pixels, sends ESC/POS raster bytes in 100-byte chunks with pacing, then sends feed and full-cut commands. The cutter command is a real ESC/POS command sent to the printer, but actual cutter operation has not been confirmed on the user's physical unit.

A successful write means the browser transferred bytes to the BLE characteristic. It is not an acknowledgement from the printer's print mechanism and does not prove that paper emerged or that the cutter moved.

## Do not assume Android support means browser support

- Android vendor support may mean an Android app/SDK or Bluetooth Classic SPP.
- Chrome Web Bluetooth uses BLE GATT and is not a generic SPP socket.
- A BLE device may still require vendor-specific UUIDs, write mode, packet size and pacing.
- ESC/POS compatibility does not guarantee the same cutter or raster commands on every firmware.
- Thai output may require raster output and must be checked on paper.

## Required details from the seller if candidate connection fails

1. Exact model suffix / hardware revision and firmware.
2. Bluetooth profile: BLE GATT or Classic SPP/RFCOMM.
3. GATT service UUID and writable characteristic UUID, if BLE.
4. Whether the characteristic supports write-with-response or write-without-response.
5. Maximum packet size / MTU and recommended pacing.
6. ESC/POS raster command compatibility.
7. Thai text/code-page support, or confirmation that raster image printing is supported.
8. Exact full/partial cutter command and any required feed-before-cut sequence.

## Print layout and font

- The 80 mm roll layout uses a left-aligned Garuda/header row, larger document heading and amount, and a blank signature area before each signature line.
- The A4 template requests A4 landscape and provides larger signature areas in two columns.
- The stylesheet and canvas renderer request the font family `TH Sarabun PSK`.
- The licensed font file `public/fonts/THSarabunPSK.woff2` is not currently in the repository. Until that exact WOFF2/TTF file is supplied and installed, the device falls back to Sarabun/system fonts; do not claim the physical print is using the exact PSK font yet.
- Garuda sharpness is bounded by the resolution and quality of the source PNG. The raster path thresholds it to high-contrast black/white at the printer's 512-dot width.

## Acceptance test on the actual Android phone

1. Open the deployed site over HTTPS in Chrome; Web Bluetooth is unavailable in ordinary insecure origins.
2. Turn on Bluetooth and power on the printer with paper loaded.
3. Open TNBJO Printer Center and tap Connect JP80.
4. Select the printer in Chrome's device chooser.
5. Confirm that the expected candidate GATT service and writable characteristic are discovered.
6. Use the BLE test-print action.
7. Check Thai glyphs, Garuda/image quality, printed width, darkness, paper feed and cutter movement.
8. Disconnect/reconnect and repeat.
9. If service/characteristic discovery fails, collect the seller's actual BLE profile and UUIDs before changing the driver.

## Print safety

- Do not send production document bytes unless GATT service and writable characteristic discovery succeeds.
- Keep device transport in the printer adapter, separated from payment workflows.
- The UI records a Bluetooth transfer event only after the write sequence resolves; this is not a physical print-success signal.
- Store print-job audit metadata, not the full sensitive document payload.
- A separate Android print-service / browser print dialog path is still available, but it is not the same as direct BLE printing.

## Paper and document size

An 80 mm roll printer prints receipt-width content (72 mm printable width). The receipt roll feeds vertically; information is composed in horizontal bands within the available 72 mm width. The A4 browser-print template uses A4 landscape orientation, with the Garuda at the top left and separate signature areas. An 80 mm printer cannot produce a full-size landscape bank cheque simply by rotating the preview. A real cheque must use bank-approved cheque stock and a suitable printer/form factor.
