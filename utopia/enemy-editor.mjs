import {remote} from "/harley-aguilar.github.io/utopia/gateway.mjs";
import { connectSheetHost } from "/harley-aguilar.github.io/utopia/embedded-sheet.mjs?v=mesa-colaborativa";

const identifier = /^[0-9a-f-]{36}$/;

export function connectEnemySheet() {
  const params = new URLSearchParams(location.search);
  const roomId = params.get("mesa");
  const tokenId = params.get("token");
  const host = connectSheetHost("enemy", { roomId, tokenId });
  let revision = 0;

  async function request(method, body) {
    if (!identifier.test(roomId ?? "") || !identifier.test(tokenId ?? "")) {
      throw new Error("Abra a ficha de inimigo pela mesa.");
    }
    const response = await remote("/api/mesas/" + roomId + "/inimigos/" + tokenId, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? "Não foi possível acessar a ficha.");
    return result;
  }

  return {
    async load() {
      const value = await request("GET");
      revision = value.revision ?? 0;
      return value;
    },
    async save(character) {
      const value = await request("PUT", { character, revision });
      revision = value.revision ?? revision;
      host.post("saved");
    },
    notifyDirty(dirty) { host.post("dirty", { dirty }); },
  };
}
