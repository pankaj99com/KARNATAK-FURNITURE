import type { Role } from "./permissions";

export type CurrentUser = {
  id: number;
  name: string;
  email: string;
  role: Role;
  stageIds: string[];
  workerId: number | null;
  mustChangePassword: boolean;
};

export class ForbiddenError extends Error {
  status = 403;
  constructor(msg = "You do not have permission to do this.") {
    super(msg);
  }
}
