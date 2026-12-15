export const DEFAULT_STARTUP_PHOTO =
  '/assets/aistudio/Neon_Gaming_Portrait_with_Crown_Emblem_27997b6a.png';

export function optimizePortraitFile(file: File, maxSize = 640): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file (JPG, PNG, or WebP).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode the selected image.'));
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const sx = Math.max(0, (img.width - side) / 2);
        // Bias vertical crop slightly toward the upper third so faces remain centered
        const sy = Math.max(0, Math.min(img.height - side, (img.height - side) * 0.22));
        const target = Math.min(maxSize, side);

        const canvas = document.createElement('canvas');
        canvas.width = target;
        canvas.height = target;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result ?? ''));
          return;
        }
        ctx.drawImage(img, sx, sy, side, side, 0, 0, target, target);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = String(reader.result ?? '');
    };
    reader.readAsDataURL(file);
  });
}
