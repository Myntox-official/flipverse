export const MediaStatuses = {
  Pending: 'pending',
  Active: 'active',
  Deleted: 'deleted'
} as const;

export type MediaStatus = (typeof MediaStatuses)[keyof typeof MediaStatuses];

export interface MediaObject {
  id: string;
  workspaceId: string;
  uploadedBy: string;
  objectKey: string;
  contentType: string;
  sizeBytes: number;
  status: MediaStatus;
  createdAt: string;
  updatedAt: string;
}
