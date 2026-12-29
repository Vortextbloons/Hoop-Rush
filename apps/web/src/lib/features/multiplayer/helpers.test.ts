import { describe, expect, it } from 'bun:test';
import { friendlyMultiplayerError } from './errors';
import { multiplayerInviteLink } from './invite-link';
import { initialLobbyView } from './multiplayer-lobby';

describe('multiplayer boundary helpers', () => {
  it('opens the lobby in the join or create view from route intent', () => {
    expect(initialLobbyView({ hasCode: false, hasFormat: false, showChooser: true })).toBe(
      'choose',
    );
    expect(initialLobbyView({ hasCode: false, hasFormat: true, showChooser: true })).toBe('create');
    expect(initialLobbyView({ hasCode: true, hasFormat: false, showChooser: true })).toBe('join');
    expect(initialLobbyView({ hasCode: false, hasFormat: false, showChooser: false })).toBe(
      'create',
    );
  });
  it('preserves the existing invite path and validates the code', () => {
    expect(multiplayerInviteLink('0042')).toBe('/multiplayer?code=0042');
    expect(() => multiplayerInviteLink('42')).toThrow();
    expect(() => multiplayerInviteLink('1234&room=other')).toThrow();
  });
  it('formats network and protocol errors with optional mode mappings', () => {
    expect(friendlyMultiplayerError(new Error('Failed to fetch'))).toContain(
      'Check your connection',
    );
    expect(friendlyMultiplayerError(new Error('invalid-code'))).toContain('4 digits');
    expect(friendlyMultiplayerError(new Error('rate-limit'))).toContain('Wait a minute');
    expect(
      friendlyMultiplayerError(new Error('custom'), (message) =>
        message === 'custom' ? 'Mode recovery' : null,
      ),
    ).toBe('Mode recovery');
    expect(friendlyMultiplayerError(new Error('x'.repeat(300)))).toHaveLength(240);
  });
});
