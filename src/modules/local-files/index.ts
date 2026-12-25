import { randomUUID } from "crypto"
import { access } from "fs/promises"
import path from "path"
import { Readable } from "stream"
import { MedusaError, ModuleProvider, Modules } from "@medusajs/framework/utils"
import type { FileTypes } from "@medusajs/framework/types"
import { LocalFileService } from "@medusajs/file-local"

/**
 * Medusa's local file provider, made to work with a separate worker.
 *
 * Files live on the server's volume, and Railway volumes can't be shared. Exports and
 * imports write a file on the server and finish on the worker, which then failed with
 * "File with key ... not found". So a file that isn't on this disk is read from the
 * server, at the same /static address the download link uses.
 */
class LocalFilesService extends LocalFileService {
  static identifier = "localfs"

  private async isHere(key: string) {
    // Let Medusa's own path check reject these.
    if (key.split(/[\\/]/).includes("..")) return true
    const file = path.resolve(this.uploadDir_, key)
    return access(file).then(
      () => true,
      () => false
    )
  }

  private async fromServer(key: string, method: "GET" | "HEAD") {
    const url = `${this.backendUrl_}/${key.split("/").map(encodeURIComponent).join("/")}`
    const res = await fetch(url, { method, signal: AbortSignal.timeout(60_000) })
    if (!res.ok) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `File ${key} is not on this disk, and the server answered ${res.status}. ` +
          "Check that MEDUSA_BACKEND_URL on the worker is the server's public address."
      )
    }
    return { res, url }
  }

  // /static is public, so exports (orders, customers) get names nobody can guess.
  private unguessable<T extends { filename: string; access?: string }>(file: T): T {
    if (!file?.filename || file.access === "public") return file
    const { dir, base } = path.parse(file.filename)
    return { ...file, filename: path.join(dir, `${randomUUID()}-${base}`) }
  }

  async upload(file: FileTypes.ProviderUploadFileDTO) {
    return super.upload(this.unguessable(file))
  }

  async getUploadStream(file: FileTypes.ProviderUploadStreamDTO) {
    return super.getUploadStream(this.unguessable(file))
  }

  async getPresignedDownloadUrl(file: FileTypes.ProviderGetFileDTO) {
    if (await this.isHere(file.fileKey)) return super.getPresignedDownloadUrl(file)
    return (await this.fromServer(file.fileKey, "HEAD")).url
  }

  async getDownloadStream(file: FileTypes.ProviderGetFileDTO) {
    if (await this.isHere(file.fileKey)) return super.getDownloadStream(file)
    const { res } = await this.fromServer(file.fileKey, "GET")
    return Readable.fromWeb(res.body as any)
  }

  async getAsBuffer(file: FileTypes.ProviderGetFileDTO) {
    if (await this.isHere(file.fileKey)) return super.getAsBuffer(file)
    const { res } = await this.fromServer(file.fileKey, "GET")
    return Buffer.from(await res.arrayBuffer())
  }
}

export default ModuleProvider(Modules.FILE, { services: [LocalFilesService] })
