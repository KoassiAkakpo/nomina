import { cleanPage, createCleanDocument } from './clean'
import { imagePageLayout } from './image-page'

/** Un PDF d'une page A4 avec l'image centrée (JPEG ou PNG, déjà préparée et tournée à l'endroit). */
export async function imageToPdf(data: Uint8Array, format: 'jpeg' | 'png'): Promise<Uint8Array> {
  const doc = await createCleanDocument()
  const image = format === 'png' ? await doc.embedPng(data) : await doc.embedJpg(data)
  const layout = imagePageLayout(image.width, image.height)
  const page = cleanPage(doc.addPage([layout.page.width, layout.page.height]))
  page.drawImage(image, layout.image)
  return doc.save()
}
