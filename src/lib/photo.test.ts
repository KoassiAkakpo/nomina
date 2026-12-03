import { describe, expect, it } from 'vitest'
import { isPhotoFile, toPhotoInfo } from './photo'

describe('toPhotoInfo', () => {
  it('prend la date de prise de vue, sinon la date de création', () => {
    const shot = new Date(2026, 5, 14, 10, 30)
    expect(toPhotoInfo({ DateTimeOriginal: shot, CreateDate: new Date(2020, 0, 1) }).dateprise).toBe(shot)
    expect(toPhotoInfo({ CreateDate: shot }).dateprise).toBe(shot)
  })

  it('ignore les dates absentes, invalides ou d’un appareil jamais réglé', () => {
    expect(toPhotoInfo({ DateTimeOriginal: '2026:06:14' }).dateprise).toBeNull()
    expect(toPhotoInfo({ DateTimeOriginal: new Date(NaN) }).dateprise).toBeNull()
    expect(toPhotoInfo({ DateTimeOriginal: new Date(1970, 0, 1) }).dateprise).toBeNull()
    expect(toPhotoInfo(null)).toEqual({ dateprise: null, appareil: null })
  })

  it('nomme l’appareil sans répéter la marque', () => {
    expect(toPhotoInfo({ Make: 'Apple', Model: 'iPhone 13' }).appareil).toBe('Apple iPhone 13')
    expect(toPhotoInfo({ Make: 'NIKON CORPORATION', Model: 'NIKON D750' }).appareil).toBe('NIKON D750')
    expect(toPhotoInfo({ Make: 'Canon', Model: 'Canon EOS 80D\0\0' }).appareil).toBe('Canon EOS 80D')
    expect(toPhotoInfo({ Make: 'samsung', Model: '  SM-A536B ' }).appareil).toBe('samsung SM-A536B')
    expect(toPhotoInfo({ Make: 'GoPro' }).appareil).toBe('GoPro')
    expect(toPhotoInfo({ Make: 3, Model: '' }).appareil).toBeNull()
  })
})

describe('isPhotoFile', () => {
  it('reconnaît les JPEG et HEIC', () => {
    expect(['a.JPG', 'b.jpeg', 'c.heic', 'd.HEIF'].every(isPhotoFile)).toBe(true)
    expect(['a.png', 'b.pdf', 'jpg'].some(isPhotoFile)).toBe(false)
  })
})
