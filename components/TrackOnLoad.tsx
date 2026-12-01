'use client';
import { useEffect } from 'react';
import { track } from '@/lib/track';

// Sends one Umami event when a server-rendered page opens (e.g. a search and how many results it found).
export default function TrackOnLoad({ name, data }: { name: string; data?: Record<string, string | number | boolean> }) {
  const key = JSON.stringify(data ?? {});
  useEffect(() => {
    track(name, JSON.parse(key));
  }, [name, key]);
  return null;
}
