import type { APIRoute } from 'astro';
import { ogSvg, renderPng } from '@/lib/brand';

export const GET: APIRoute = async () => new Response(new Uint8Array(await renderPng(await ogSvg(), 1200)), { headers: { 'Content-Type': 'image/png' } });
