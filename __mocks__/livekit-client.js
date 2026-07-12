export class Room {
  constructor() {}
  on() {}
  connect() {}
  disconnect() {}
  get localParticipant() { return { setMicrophoneEnabled: () => {}, setCameraEnabled: () => {}, setScreenShareEnabled: () => {} }; }
}
export const RoomEvent = {};
export const ConnectionState = {
  Disconnected: 'disconnected',
  Connecting: 'connecting',
  Connected: 'connected',
  Reconnecting: 'reconnecting',
};
export const Track = {};
export class RemoteParticipant {}
export class LocalParticipant {}
