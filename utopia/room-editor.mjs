import {remote} from "/harley-aguilar.github.io/utopia/gateway.mjs";
import { connectSheetHost } from "/harley-aguilar.github.io/utopia/embedded-sheet.mjs?v=mesa-colaborativa";

export function connectRoomSheet() {
  const params = new URLSearchParams(location.search);
  const room = params.get("mesa") ?? "";
  const member = params.get("pessoa");
  const embedded = window.parent !== window && params.get("embutida") === "1";
  const host = connectSheetHost("member", { roomId: room, memberId: member });
  const valid = /^[0-9a-f-]{36}$/.test(room);
  const base = "/api/mesas/" + room + "/fichas";
  const path = member ? base + "?" + new URLSearchParams({ pessoa: member }) : base;
  let revision = 0;

  async function request(url, method = "GET", body) {
    if (!valid) throw new Error("Abra a ficha pela Mesa 2D.");
    const response = await remote(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? "Não foi possível acessar a ficha da mesa.");
    return result;
  }

  return {
    embedded,
    back: valid ? "/harley-aguilar.github.io/utopia/mesa.html?" + new URLSearchParams({ mesa: room }) : "/harley-aguilar.github.io/utopia/mesa.html",
    async load() {
      const data = await request(path);
      revision = data.revision ?? 0;
      return data;
    },
    async save(character) {
      const data = await request(path, "PUT", { character, revision });
      revision = data.revision ?? revision;
      if (embedded) host.post("saved");
    },
    roll(sides, label) { return request(base + "/rolar", "POST", { sides, label }); },
    notifyDirty(dirty) { if (embedded) host.post("dirty", { dirty }); },
  };
}
