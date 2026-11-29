import { generateKeyPairSync, createVerify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { makeJwt } from './jwt'

describe('JWT för Enable Banking', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const appId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
  const jwt = makeJwt(appId, pem, 1700000000)
  const [h, b, sig] = jwt.split('.')
  const dec = (x: string) => JSON.parse(Buffer.from(x.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString())
  it('har rätt huvud och innehåll enligt dokumentationen', () => {
    expect(dec(h)).toEqual({ typ: 'JWT', alg: 'RS256', kid: appId })
    expect(dec(b)).toEqual({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: 1700000000, exp: 1700003600 })
  })
  it('är base64url utan utfyllnad', () => {
    expect(jwt).not.toMatch(/[=+/]/)
  })
  it('signaturen går att verifiera med den publika nyckeln', () => {
    const v = createVerify('RSA-SHA256')
    v.update(`${h}.${b}`)
    expect(v.verify(publicKey, Buffer.from(sig.replace(/-/g, '+').replace(/_/g, '/'), 'base64'))).toBe(true)
  })
})
