// SPDX-License-Identifier: Apache-2.0
import {
  connectMcpServerMutation,
  disconnectMcpServerMutation,
  listMcpConnectionsOptions,
  listMcpConnectionsQueryKey,
  listMcpServersQueryKey,
  listMyMcpServersQueryKey,
} from '@gen/api/@tanstack/react-query.gen';
import type { McpConnectionDto } from '@gen/api/types.gen';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { failureOf } from '@/shared/api/failureOf';
import { ready } from '@/shared/api/ready';
import { leaveFor } from '@/shared/lib/leave';
import { type ConnectionsOutcome, hostOf } from './connections';

export interface McpConnectionsViewModel {
  /** The caller's OAuth servers first, by name; an administrator also sees the shared ones they do not use. */
  readonly connections: readonly McpConnectionDto[] | undefined;
  /** Ostrom's redirect URI, to register a client with an authorization server. */
  readonly redirectUri: string | undefined;
  readonly failure: Error | undefined;
}

export function useMcpConnections(): McpConnectionsViewModel {
  const page = useQuery(ready(listMcpConnectionsOptions()));
  return {
    connections: page.data?.items,
    redirectUri: page.data?.redirectUri,
    failure: failureOf(page.error),
  };
}

/** A sign-in the server started: where the browser goes once the person has seen the host. */
export interface PendingSignIn {
  readonly server: string;
  readonly host: string;
  /** Goes to the authorization server's page. */
  readonly proceed: () => void;
}

export interface McpConnectViewModel {
  readonly connect: (server: string) => void;
  readonly disconnect: (server: string) => void;
  /** The server being connected or disconnected. */
  readonly pending: string | undefined;
  /** The server whose sign-in is being started. */
  readonly starting: string | undefined;
  /** The sign-in waiting for the person to leave, with the host it goes to. */
  readonly signIn: PendingSignIn | undefined;
  readonly cancel: () => void;
  readonly failure: Error | undefined;
  /** The page the server named is not one the console opens. */
  readonly refused: boolean;
}

/** What `connect` holds between the start and the person's go: the address lives here only, never stored or logged. */
interface Held {
  readonly server: string;
  readonly host: string;
  readonly url: string;
}

export function useMcpConnect(): McpConnectViewModel {
  const queryClient = useQueryClient();
  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: listMcpConnectionsQueryKey() }),
      queryClient.invalidateQueries({ queryKey: listMcpServersQueryKey() }),
      queryClient.invalidateQueries({ queryKey: listMyMcpServersQueryKey() }),
    ]);
  }, [queryClient]);
  const [held, setHeld] = useState<Held | undefined>(undefined);
  const [refused, setRefused] = useState(false);
  const started = useMutation({ ...connectMcpServerMutation(), gcTime: 0 });
  const dropped = useMutation({ ...disconnectMcpServerMutation(), onSettled: refresh });
  const { mutate: startMutate, reset: resetStart } = started;
  const { mutate: dropMutate, reset: resetDrop } = dropped;
  const connect = useCallback(
    (server: string) => {
      resetDrop();
      setHeld(undefined);
      setRefused(false);
      startMutate(
        { path: { name: server } },
        {
          onSuccess: (start) => {
            resetStart();
            const url = start.authorizationUrl;
            if (start.status !== 'redirect' || url === undefined || url === null) {
              // `connected`: a service account's token was fetched, the list shows it.
              void refresh();
              return;
            }
            const host = start.host ?? hostOf(url);
            if (host === undefined) setRefused(true);
            else setHeld({ server, host, url });
          },
        },
      );
    },
    [startMutate, resetStart, resetDrop, refresh],
  );
  const disconnect = useCallback(
    (server: string) => {
      resetStart();
      setHeld(undefined);
      setRefused(false);
      dropMutate({ path: { name: server } });
    },
    [dropMutate, resetStart],
  );
  const cancel = useCallback(() => {
    setHeld(undefined);
  }, []);
  return {
    connect,
    disconnect,
    starting: started.isPending ? started.variables.path.name : undefined,
    pending: started.isPending
      ? started.variables.path.name
      : dropped.isPending
        ? dropped.variables.path.name
        : undefined,
    signIn:
      held === undefined
        ? undefined
        : {
            server: held.server,
            host: held.host,
            proceed: () => {
              setHeld(undefined);
              setRefused(!leaveFor(held.url, { loopback: true }));
            },
          },
    cancel,
    failure: failureOf(started.error ?? dropped.error),
    refused,
  };
}

/**
 * What the authorization server's redirect brought back (`?connected=<server>`, `?error=<type>`), read once: the
 * address is cleaned at once, so a reload or a shared link says nothing again.
 */
export function useConnectionsOutcome(): ConnectionsOutcome {
  const search = useSearch({ from: '/mcp/connections' });
  const navigate = useNavigate();
  const [outcome] = useState<ConnectionsOutcome>(() => ({
    connected: search.connected,
    error: search.error,
  }));
  const back = search.connected !== undefined || search.error !== undefined;
  useEffect(() => {
    if (back) void navigate({ to: '/mcp/connections', search: {}, replace: true });
  }, [back, navigate]);
  return outcome;
}
