# Android browser printer compatibility checklist

The target is a receipt printer similar to the user-supplied product images: 80 mm thermal printer, Bluetooth, auto cutter, advertised Android support. The exact model and Bluetooth profile have not yet been verified.

## Do not assume Android support means web support

- Android vendor support may mean a native Android SDK or Bluetooth Classic SPP.
- Web Bluetooth in Chrome is designed for BLE GATT devices.
- A Classic SPP-only printer cannot be connected directly through the standard Web Bluetooth API.
- A printer can be BLE but still require a vendor-specific GATT service/characteristic and encoding protocol.
- ESC/POS compatibility is also not guaranteed by the product listing alone.

## Required details from the device/seller

1. Exact brand and model number.
2. Bluetooth profile: BLE GATT or Classic SPP/RFCOMM.
3. GATT service UUID and writable characteristic UUID (if BLE).
4. ESC/POS command compatibility and supported code pages.
5. Thai language support or raster graphics support.
6. Auto-cutter command support.
7. Android connection app/SDK requirements.

## Acceptance test on the actual Android phone

1. Open the deployed site on HTTPS using Chrome.
2. Tap Connect Printer from a user gesture.
3. Check that the device is discoverable in the Web Bluetooth chooser.
4. Establish GATT connection and discover the documented service/characteristic.
5. Send a short, low-risk test payload.
6. Test Thai text; if garbled, test raster-image output.
7. Test logo/Garuda image at a safe raster width and darkness.
8. Test cut command only after confirming cutter support.
9. Disconnect/reconnect and verify behavior after tab backgrounding.

## Print safety

- Do not send unverified bytes to a production printer.
- Keep printer commands behind an adapter with a known model profile.
- Include a test-print action separated from final document printing.
- Store a print-job audit record with user, document, timestamp, template, and outcome; do not store sensitive payloads unnecessarily.

## Paper and document size

An 80 mm roll printer prints receipt-width content. It can render a payment receipt or compact payment voucher. It cannot produce a full-size landscape bank cheque simply by rotating the preview. A real cheque must use appropriate bank cheque stock and a printer designed for that form factor.
