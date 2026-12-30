export const ROOM_PROTOCOL_VERSION = 2;

export function describeLegacyRoomRejection(roomProtocolVersion: number): string {
  return `This room uses protocol ${String(roomProtocolVersion)}, which is no longer supported. Start a new room to play.`;
}
