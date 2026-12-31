// identity module: Users, roles, sign-in and sessions, staff records (FR-01, FR-11).
//
// This file is the module's public interface. Other modules may import
// only from here, never from this module's inner files.
export { hashPassword, login, protectedAction, logout, staffRoles } from './sessions.js';
