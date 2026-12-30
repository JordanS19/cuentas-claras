export type Result = { ok: true; message?: string; undoId?: string } | { ok: false; error: string };
export type Action = (f: FormData) => Promise<Result>;
