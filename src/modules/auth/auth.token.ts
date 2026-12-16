// The token of an "Authorization: Bearer <token>" header, as the mobile app sends it. undefined
// without the header; '' when the header is there but malformed, so the request is rejected (401)
// instead of going on as a visitor's
export const readBearerToken = (header: string | undefined) => {
  if (header === undefined) return undefined
  return /^Bearer +(\S+) *$/i.exec(header)?.[1] ?? ''
}
