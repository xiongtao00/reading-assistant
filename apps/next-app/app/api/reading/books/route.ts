import { listBooks } from "@libs/reading/store";
export const runtime = "nodejs";
export async function GET() { return Response.json({ books: await listBooks() }); }
