// SPDX-License-Identifier: Apache-2.0
import {
  createMcpServerMutation,
  createSecretMutation,
  deleteMcpServerMutation,
  deleteSecretMutation,
  getMcpUsageOptions,
  getMcpUsageQueryKey,
  listMcpCallsOptions,
  listMcpHostedProcessesOptions,
  listMcpHostedProcessesQueryKey,
  listMcpServersOptions,
  listMcpServersQueryKey,
  listSecretsOptions,
  listSecretsQueryKey,
  restartMcpHostedProcessMutation,
  rotateSecretMutation,
  saveMcpServerMutation,
} from '@gen/api/@tanstack/react-query.gen';
import type {
  McpCallDto,
  McpHostedProcessDto,
  McpOAuthDto,
  McpServerDto,
  SecretResponse,
} from '@gen/api/types.gen';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { failureOf } from '@/shared/api/failureOf';
import { ready } from '@/shared/api/ready';

export interface McpViewModel {
  readonly servers: readonly McpServerDto[] | undefined;
  /** The organization's secrets, to say which ones a server still lacks. */
  readonly secrets: readonly SecretResponse[] | undefined;
  readonly callsByServer: Readonly<Record<string, number>> | undefined;
  readonly calls: readonly McpCallDto[] | undefined;
  readonly failure: Error | undefined;
}

export function useMcp(): McpViewModel {
  const servers = useQuery(ready(listMcpServersOptions()));
  const secrets = useQuery(ready(listSecretsOptions()));
  const usage = useQuery(ready(getMcpUsageOptions()));
  const calls = useQuery(ready(listMcpCallsOptions()));
  return {
    servers: servers.data?.items,
    secrets: secrets.data?.items,
    callsByServer: usage.data?.byServer,
    calls: calls.data?.items,
    // Missing secrets or usage would read as "nothing missing" and "0 calls": any failed part is said.
    failure: failureOf(servers.error ?? secrets.error ?? usage.error ?? calls.error),
  };
}

function useInvalidate(): (keys: readonly (readonly unknown[])[]) => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(
    async (keys) => {
      await Promise.all(
        keys.map(async (queryKey) => {
          await queryClient.invalidateQueries({ queryKey });
        }),
      );
    },
    [queryClient],
  );
}

export interface McpChangeViewModel {
  /** `onDone` runs once the server took it: the form clears then, not before. */
  readonly add: (server: McpServerDto, onDone: () => void) => void;
  readonly toggle: (server: McpServerDto) => void;
  readonly remove: (name: string) => void;
  /** The OAuth setup is fixed at creation: only the secret holding its client secret changes. */
  readonly changeClientSecret: (server: McpServerDto, oauth: McpOAuthDto, secret: string) => void;
  /** The server being saved, or `true` while one is added. */
  readonly pending: string | true | undefined;
  readonly failure: Error | undefined;
}

export function useMcpChange(): McpChangeViewModel {
  const invalidate = useInvalidate();
  const refresh = useCallback(async () => {
    await invalidate([listMcpServersQueryKey(), getMcpUsageQueryKey()]);
  }, [invalidate]);
  const create = useMutation({ ...createMcpServerMutation(), onSuccess: refresh });
  const save = useMutation({ ...saveMcpServerMutation(), onSettled: refresh });
  const drop = useMutation({ ...deleteMcpServerMutation(), onSettled: refresh });
  const { mutate: createMutate, reset: resetCreate } = create;
  const { mutate: saveMutate, reset: resetSave } = save;
  const { mutate: dropMutate, reset: resetDrop } = drop;
  const add = useCallback(
    (server: McpServerDto, onDone: () => void) => {
      resetSave();
      resetDrop();
      createMutate({ body: server }, { onSuccess: onDone });
    },
    [createMutate, resetSave, resetDrop],
  );
  const toggle = useCallback(
    (server: McpServerDto) => {
      resetCreate();
      resetDrop();
      saveMutate({ path: { name: server.name }, body: { ...server, enabled: server.enabled !== true } });
    },
    [saveMutate, resetCreate, resetDrop],
  );
  const remove = useCallback(
    (name: string) => {
      resetCreate();
      resetSave();
      dropMutate({ path: { name } });
    },
    [dropMutate, resetCreate, resetSave],
  );
  const changeClientSecret = useCallback(
    (server: McpServerDto, oauth: McpOAuthDto, secret: string) => {
      resetCreate();
      resetDrop();
      saveMutate({
        path: { name: server.name },
        body: { ...server, oauth: { ...oauth, clientSecret: secret } },
      });
    },
    [saveMutate, resetCreate, resetDrop],
  );
  return {
    add,
    toggle,
    remove,
    changeClientSecret,
    pending: create.isPending
      ? true
      : save.isPending
        ? save.variables.path.name
        : drop.isPending
          ? drop.variables.path.name
          : undefined,
    failure: failureOf(create.error ?? save.error ?? drop.error),
  };
}

export interface SecretsViewModel {
  readonly secrets: readonly SecretResponse[] | undefined;
  readonly failure: Error | undefined;
}

export function useSecrets(): SecretsViewModel {
  const secrets = useQuery(ready(listSecretsOptions()));
  return { secrets: secrets.data?.items, failure: failureOf(secrets.error) };
}

export interface SecretChangeViewModel {
  /** The value goes to the server once and is never read back; `onDone` clears the field that held it. */
  readonly create: (name: string, value: string, onDone: () => void) => void;
  readonly rotate: (name: string, value: string, onDone: () => void) => void;
  readonly remove: (name: string) => void;
  /** The secret being saved, or `true` while one is created. */
  readonly pending: string | true | undefined;
  readonly failure: Error | undefined;
}

export function useSecretChange(): SecretChangeViewModel {
  const invalidate = useInvalidate();
  const refresh = useCallback(async () => {
    await invalidate([listSecretsQueryKey()]);
  }, [invalidate]);
  // A secret's value rides in the mutation's variables: forgotten as soon as the server took it, and never cached.
  const created = useMutation({ ...createSecretMutation(), gcTime: 0, onSuccess: refresh });
  const rotated = useMutation({ ...rotateSecretMutation(), gcTime: 0, onSuccess: refresh });
  const dropped = useMutation({ ...deleteSecretMutation(), onSettled: refresh });
  const { mutate: createMutate, reset: resetCreate } = created;
  const { mutate: rotateMutate, reset: resetRotate } = rotated;
  const { mutate: dropMutate, reset: resetDrop } = dropped;
  const create = useCallback(
    (name: string, value: string, onDone: () => void) => {
      resetRotate();
      resetDrop();
      createMutate(
        { body: { name, value } },
        {
          onSuccess: () => {
            resetCreate();
            onDone();
          },
        },
      );
    },
    [createMutate, resetCreate, resetRotate, resetDrop],
  );
  const rotate = useCallback(
    (name: string, value: string, onDone: () => void) => {
      resetCreate();
      resetDrop();
      rotateMutate(
        { path: { name }, body: { name, value } },
        {
          onSuccess: () => {
            resetRotate();
            onDone();
          },
        },
      );
    },
    [rotateMutate, resetRotate, resetCreate, resetDrop],
  );
  const remove = useCallback(
    (name: string) => {
      resetCreate();
      resetRotate();
      dropMutate({ path: { name } });
    },
    [dropMutate, resetCreate, resetRotate],
  );
  return {
    create,
    rotate,
    remove,
    pending: created.isPending
      ? true
      : rotated.isPending
        ? rotated.variables.path.name
        : dropped.isPending
          ? dropped.variables.path.name
          : undefined,
    failure: failureOf(created.error ?? rotated.error ?? dropped.error),
  };
}

/** The host's states move (a start, a backoff): read them again every so often while the screen is open. */
export const HOSTED_POLL_MS = 15_000;

export interface McpHostedViewModel {
  readonly processes: readonly McpHostedProcessDto[] | undefined;
  /** False when the MCP host did not answer: the states are then the ones last recorded. */
  readonly hostReachable: boolean | undefined;
  readonly failure: Error | undefined;
}

/** The hosted stdio processes, read live from the host; an administrator's view. */
export function useMcpHosted(): McpHostedViewModel {
  const hosted = useQuery(
    ready(listMcpHostedProcessesOptions(), { retry: false, refetchInterval: HOSTED_POLL_MS }),
  );
  return {
    processes: hosted.data?.items,
    hostReachable: hosted.data?.hostReachable,
    failure: failureOf(hosted.error),
  };
}

export interface McpRestartViewModel {
  /** Stops the process and lifts its backoff; the next call starts it again. */
  readonly restart: (process: McpHostedProcessDto) => void;
  /** The process being restarted: its server, and its member for a per-member one. */
  readonly pending: { readonly server: string; readonly member: string | undefined } | undefined;
  readonly failure: Error | undefined;
}

export function useMcpRestart(): McpRestartViewModel {
  const invalidate = useInvalidate();
  const mutation = useMutation({
    ...restartMcpHostedProcessMutation(),
    onSettled: async () => {
      await invalidate([listMcpHostedProcessesQueryKey(), listMcpServersQueryKey()]);
    },
  });
  const { mutate } = mutation;
  const restart = useCallback(
    (process: McpHostedProcessDto) => {
      mutate({
        body:
          process.member === undefined || process.member === null
            ? { server: process.server }
            : { server: process.server, member: process.member },
      });
    },
    [mutate],
  );
  return {
    restart,
    pending: mutation.isPending
      ? { server: mutation.variables.body.server, member: mutation.variables.body.member ?? undefined }
      : undefined,
    failure: failureOf(mutation.error),
  };
}
