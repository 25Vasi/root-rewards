/**
 * Always-visible helper under “Choose photo”.
 * Explains gallery + camera options and the Android Google Photos sign-in prompt
 * without blocking the file-picker user gesture.
 */
export function AskLeafyPhotoPickerHint() {
  return (
    <p className="max-w-md text-xs leading-snug text-muted-foreground sm:text-[0.8125rem] sm:leading-relaxed">
      Take a photo or choose one from your gallery. If a Google Photos account
      prompt appears, dismiss it and pick from your device.
    </p>
  );
}
