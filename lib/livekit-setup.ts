// ============================================================
// LiveKit setup — web / default (no-op)
// ------------------------------------------------------------
// Browsers provide WebRTC natively, so there are no globals to register and no
// native audio session to manage. The native counterpart lives in
// lib/livekit-setup.native.ts (Metro picks the right file per platform).
// ============================================================

export async function startAudioSession() {}
export async function stopAudioSession() {}
