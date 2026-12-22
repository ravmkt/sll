import type { FiscalEmitInput, FiscalEnv, FiscalProvider, FiscalResult } from "../types.ts";

export class FocusNfeAdapter implements FiscalProvider {
  readonly name = "focusnfe" as const;

  private stub(): FiscalResult {
    return {
      ok: false,
      provider: "focusnfe",
      status: "erro",
      friendlyMessage: "Provedor Focus NFe reservado para escala futura (não ativado).",
    };
  }

  async emitir(_input: FiscalEmitInput): Promise<FiscalResult> { return this.stub(); }
  async consultar(_ref: string, _env: FiscalEnv): Promise<FiscalResult> { return this.stub(); }
  async cancelar(_ref: string, _reason: string, _env: FiscalEnv): Promise<FiscalResult> { return this.stub(); }
  async cartaCorrecao(_ref: string, _text: string, _seq: number, _env: FiscalEnv): Promise<FiscalResult> { return this.stub(); }
  async inutilizar(_s: number, _f: number, _t: number, _r: string, _env: FiscalEnv): Promise<FiscalResult> { return this.stub(); }
  async baixarXml(_ref: string, _env: FiscalEnv) { return { ok: false, error: "Focus NFe não ativado." }; }
  async baixarPdf(_ref: string, _env: FiscalEnv) { return { ok: false, error: "Focus NFe não ativado." }; }
  async listarRecebidas(_cnpj: string, _env: FiscalEnv) { return { ok: false, error: "Focus NFe não ativado." }; }
}
