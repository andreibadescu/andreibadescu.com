import type { APIRoute } from 'astro';
import { faviconSvg, renderPng } from '@/lib/brand';

// iOS rounds the corners itself, so this one is a full square.
export const GET: APIRoute = async () =>
  new Response(new Uint8Array(await renderPng(await faviconSvg({ rounded: false }), 180)), { headers: { 'Content-Type': 'image/png' } });
