import type { CreateTaskItemRequest } from '../../types';

export type CreateTaskItemOptions = Pick<CreateTaskItemRequest, 'projectId' | 'category' | 'description'> & {
  workspaceId?: string | null;
};
