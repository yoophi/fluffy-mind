// Embed a portable JPEG so moving the document never breaks its thumbnails.
export async function readNodePhoto(file: File): Promise<string> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("사진을 읽을 수 없습니다. 다른 이미지 파일을 선택하세요.");
  });
  try {
    const scale = Math.min(1, 640 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("사진을 변환할 수 없습니다.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    image.close();
  }
}
