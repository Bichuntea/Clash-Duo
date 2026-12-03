export function redactDiagnostic(value) {
  return String(value)
    .replace(/\b(?:https?|socks5h?|socks):\/\/[^\s"'<>]+/gi, '[地址已隐藏]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[标识已隐藏]')
    .replace(/\b(password|passwd|token|secret|key)\s*[:=]\s*[^\s,;]+/gi, '$1=[已隐藏]');
}
