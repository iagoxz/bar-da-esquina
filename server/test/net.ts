// Cliente Colyseus mínimo para testes e bot, com a mesma cara do antigo socket (emit/on/call).
import { Client } from '@colyseus/sdk';

export async function connectBar(port: number | string) {
  const room = await new Client(`http://localhost:${port}`).joinOrCreate('bar');
  room.reconnection.enabled = false; // o servidor reconhece pelo token; reconectar é entrar de novo
  return {
    room,
    /** mensagem com resposta (o handler do servidor retorna o valor) */
    call: <T = any>(ev: string, arg?: unknown) => room.request(ev, arg ?? {}) as Promise<T>,
    emit: (ev: string, arg?: unknown) => room.send(ev, arg ?? {}),
    on: (ev: string, cb: (payload: any) => void) => room.onMessage(ev, cb),
    close: () => room.leave(),
  };
}
export type BarConn = Awaited<ReturnType<typeof connectBar>>;
