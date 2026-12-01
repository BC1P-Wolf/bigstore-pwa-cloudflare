export function orderAttachmentPath(orderId, value) {
  if (!value) return null;
  const apiPath = "/api/orders/" + encodeURIComponent(orderId) + "/attachments";
  if (value.startsWith(apiPath + "?file=")) return value;
  try {
    const url = new URL(value);
    if (url.hostname !== "firebasestorage.googleapis.com") return null;
    const object = decodeURIComponent(url.pathname.split("/o/")[1] || "");
    const prefix = "orders/" + orderId + "/attachments/";
    if (!object.startsWith(prefix)) return null;
    return apiPath + "?file=" + encodeURIComponent(object.slice(prefix.length));
  } catch {
    return null;
  }
}
