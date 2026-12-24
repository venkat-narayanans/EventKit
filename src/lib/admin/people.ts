import { callAccounts } from "../accountsDb";
import { getServerWorkspace, readWorkspace } from "../serverStore";

export type PersonRole = "student" | "organizer" | "volunteer" | "staff";
export interface Person {
  /** The id in the accounts tables, or the app account's own id before a first new sign-in. */
  id: string;
  userId: string | null;
  email: string;
  name: string;
  roles: PersonRole[];
  status: "active" | "suspended";
  createdAt: string;
  lastSignInAt: string | null;
  organizerId: string | null;
  participantId: string | null;
}
interface UserRow {
  id: string;
  email: string;
  status: "active" | "suspended";
  organizerId: string | null;
  participantId: string | null;
  staffRole: string | null;
  createdAt: string;
  lastSignInAt: string | null;
}

/** Everyone, one line per email address, across the accounts tables and the app's own accounts. */
export async function listPeople(): Promise<Person[]> {
  const users: UserRow[] = [];
  for (let offset = 0; ; offset += 5000) {
    const { rows } = await callAccounts<{ rows: UserRow[] }>("app_users_page", {
      p_search: "", p_status: "", p_role: "", p_sort: "email", p_down: false, p_offset: offset, p_limit: 5000,
    });
    users.push(...rows);
    if (rows.length < 5000) break;
  }
  return readWorkspace(() => {
    const { organizers, participants } = getServerWorkspace();
    const people = new Map<string, Person>();
    for (const u of users) {
      people.set(u.email, {
        id: u.id, userId: u.id, email: u.email, name: "", roles: u.staffRole ? ["staff"] : [], status: u.status,
        createdAt: u.createdAt, lastSignInAt: u.lastSignInAt, organizerId: null, participantId: null,
      });
    }
    const open = (email: string, id: string, name: string, createdAt: string): Person => {
      const key = email.trim().toLowerCase();
      const person: Person = people.get(key) || {
        id, userId: null, email: key, name, roles: [], status: "active", createdAt, lastSignInAt: null, organizerId: null, participantId: null,
      };
      people.set(key, person);
      person.name ||= name;
      if (createdAt && createdAt < person.createdAt) person.createdAt = createdAt;
      return person;
    };
    for (const o of organizers) {
      const person = open(o.email, o.id, o.name, o.createdAt);
      person.organizerId = o.id;
      person.roles.push(o.accountRole === "volunteer" ? "volunteer" : "organizer");
    }
    for (const p of participants) {
      const person = open(p.email, p.id, p.name, p.createdAt);
      person.participantId = p.id;
      person.roles.push("student");
    }
    return Array.from(people.values());
  });
}

export async function findPerson(id: string): Promise<Person | null> {
  return (await listPeople()).find((p) => p.id === id || p.organizerId === id || p.participantId === id) || null;
}
