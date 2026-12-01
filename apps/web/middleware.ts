import { NextResponse, type NextRequest } from "next/server";

// Só vale no programa instalado (AEROMI_LOCAL=1): como não há login, o painel local só responde à janela do Aeromi,
// que manda a chave em cada pedido. O agente usa o próprio token e os arquivos usam URL assinada.
export function middleware(req: NextRequest) {
  if (process.env.AEROMI_LOCAL !== "1") return NextResponse.next();
  const key = process.env.AEROMI_KEY;
  if (key && req.headers.get("x-aeromi-key") === key) return NextResponse.next();
  return new NextResponse("Abra o Aeromi pelo programa.", { status: 403 });
}

export const config = { matcher: ["/((?!api/agent|api/storage|_next/static|_next/image|favicon.ico).*)"] };
