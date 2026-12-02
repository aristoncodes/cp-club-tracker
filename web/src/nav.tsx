import { useEffect, useRef, useState, type RefObject } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api, signOut, type Announcement, type Me } from './api';
import { ratingLabel, type Confidence, type LearnTopic, type LearnTopics } from 'shared/learn';
import { Avatar, Flame, InboxList, Logo } from './ui';
import { JudgeChip, staticJson } from './pages/learn';

const SECTIONS = [
  { to: '/', label: 'Home', short: 'Home', icon: <path d="m3 11 9-8 9 8M5 10v10h14V10" /> },
  { to: '/learn', label: 'Learn', short: 'Learn', icon: <path d="M12 6c-2-1.500-5-2-9-2v14c4 0 7 .500 9 2 2-1.500 5-2 9-2V4c-4 0-7 .500-9 2zM12 6v14" /> },
  { to: '/practice', label: 'Practice', short: 'Practice', icon: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></> },
  { to: '/compete', label: 'Compete', short: 'Compete', icon: <path d="m4 4 10 10M20 4 10 14M3 17l4 4M21 17l-4 4M14 14l2 2M10 14l-2 2" /> },
  { to: '/leaderboard', label: 'Leaderboard', short: 'Board', icon: <path d="M5 21V10M12 21V4M19 21v-8" /> },
];

type Person = { id: number; name: string; username: string | null };
type FoundProblem = { platform: string; problemId: string; name: string; url: string; estRating: number; confidence: Confidence };
type Found = { people: Person[]; problems: FoundProblem[] };
const NOTHING = { people: [], problems: [], topics: [] } as Found & { topics: LearnTopic[] };
const SEARCH_TOPICS = 4;

const SEARCH_DELAY_MS = 200;
const iconButton = 'lift relative flex size-10 cursor-pointer items-center justify-center rounded-full border border-line bg-card';

// Closes a dropdown on a click outside it or on Esc.
function useDismiss(box: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
}

function BellMenu({ unread, onSeen }: { unread: number; onSeen: () => void }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Announcement[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, () => setOpen(false));

  async function toggle() {
    setOpen(!open);
    if (open) return;
    const inbox = await api<{ items: Announcement[] }>('/announcements');
    setItems(inbox.items);
    if (unread) {
      await api('/announcements/seen', 'POST');
      onSeen();
    }
  }

  return (
    <div ref={box} className="relative">
      <button aria-label={unread ? `Announcements, ${unread} unread` : 'Announcements'} aria-expanded={open} onClick={toggle} className={iconButton}>
        <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.300 21a2 2 0 0 0 3.400 0" /></svg>
        {unread > 0 && <i className="absolute top-2 right-2 size-2 rounded-full bg-pink" />}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 max-h-[70vh] w-[380px] max-w-[calc(100vw-32px)] overflow-y-auto rounded-[20px] border border-line bg-card">
          {items && <InboxList items={items} />}
        </div>
      )}
    </div>
  );
}

// Members only for now; problems and topics join it with Learn.
function Search() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(NOTHING);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const close = () => {
    setOpen(false);
    setExpanded(false);
  };
  useDismiss(box, open || expanded, close);

  useEffect(() => {
    const focusOnSlash = (event: KeyboardEvent) => {
      if (event.key !== '/' || (event.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
      event.preventDefault();
      setExpanded(true);
      input.current?.focus();
    };
    document.addEventListener('keydown', focusOnSlash);
    return () => document.removeEventListener('keydown', focusOnSlash);
  }, []);

  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setFound(NOTHING);
      setFailed(false);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      Promise.all([api<Found>(`/search?q=${encodeURIComponent(text)}`), staticJson<LearnTopics>('topics').catch(() => null)])
        .then(([found, learn]) => current && setFound({ ...found, topics: (learn?.topics ?? []).filter((t) => t.title.toLowerCase().includes(text.toLowerCase())).slice(0, SEARCH_TOPICS) }))
        .catch(() => current && (setFailed(true), setFound(NOTHING)));
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  const go = (id: number) => {
    setQuery('');
    close();
    navigate(`/u/${id}`);
  };

  return (
    <>
      <button
        aria-label="Search"
        onClick={() => {
          setExpanded(true);
          setTimeout(() => input.current?.focus());
        }}
        className={`${iconButton} sm:hidden`}
      >
        <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.500-3.500" /></svg>
      </button>
      <div ref={box} role="search" className={`relative ${expanded ? 'max-sm:fixed max-sm:inset-x-0 max-sm:top-0 max-sm:z-30 max-sm:border-b max-sm:border-line max-sm:bg-ink max-sm:p-3' : 'max-sm:hidden'}`}>
        <label className="flex h-10 items-center gap-2 rounded-full border border-line bg-card px-4 focus-within:border-lime">
          <span className="sr-only">Search people, problems and topics</span>
          <input
            ref={input}
            type="search"
            value={query}
            placeholder="Search people, problems, topics"
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            className="h-full min-w-0 flex-1 bg-transparent text-text outline-none sm:w-44"
          />
          <kbd aria-hidden className="num hidden rounded-md bg-card-2 px-1.5 text-xs text-muted sm:block">/</kbd>
        </label>
        {open && query.trim() && (
          <ul className="absolute inset-x-3 z-30 mt-2 overflow-hidden rounded-[20px] border border-line bg-card sm:inset-x-auto sm:right-0 sm:w-72">
            {!found.people.length && !found.problems.length && !found.topics.length && <li className="p-3 text-muted">{failed ? 'Search failed. Try again.' : 'Nothing found.'}</li>}
            {found.topics.map((topic) => (
              <li key={topic.id}>
                <Link to={`/learn/topic/${topic.id}`} onClick={() => { setQuery(''); close(); }} className="flex min-h-11 items-center gap-2 px-3 hover:bg-card-2">
                  <span className="handle text-xs text-violet-soft">TOPIC</span>
                  <span className="min-w-0 flex-1 truncate font-bold">{topic.title}</span>
                </Link>
              </li>
            ))}
            {found.problems.map((problem) => (
              <li key={`${problem.platform}:${problem.problemId}`}>
                <a href={problem.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-2 px-3 hover:bg-card-2">
                  <JudgeChip platform={problem.platform} />
                  <span className="min-w-0 flex-1 truncate font-bold">{problem.name}</span>
                  <span className="num text-xs text-muted">{ratingLabel(problem.estRating, problem.confidence)}</span>
                </a>
              </li>
            ))}
            {found.people.map((person) => (
              <li key={person.id}>
                <button onClick={() => go(person.id)} className="flex min-h-11 w-full cursor-pointer items-center gap-2 px-3 text-left hover:bg-card-2">
                  <Avatar userId={person.id} name={person.name} size={28} />
                  <span className="min-w-0 flex-1 truncate font-bold">{person.name}</span>
                  {person.username && <span className="handle truncate text-xs text-muted">@{person.username}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function AvatarMenu({ me }: { me: Me }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, () => setOpen(false));
  const item = 'flex min-h-11 w-full cursor-pointer items-center px-4 text-left font-bold hover:bg-card-2';
  return (
    <div ref={box} className="relative">
      <button aria-label="Account menu" aria-expanded={open} onClick={() => setOpen(!open)} className={`cursor-pointer rounded-full ${pathname === '/profile' ? 'outline-2 outline-offset-2 outline-lime' : ''}`}>
        <Avatar userId={me.user.id} name={me.user.name} size={40} />
      </button>
      {open && (
        <div onClick={() => setOpen(false)} className="absolute right-0 z-30 mt-2 w-48 overflow-hidden rounded-[20px] border border-line bg-card py-1">
          <Link to="/profile" className={item}>Profile</Link>
          <Link to="/settings" className={item}>Settings</Link>
          {me.user.role !== 'student' && <Link to="/admin" className={item}>Admin</Link>}
          <button onClick={signOut} className={`${item} text-pink-text`}>Sign out</button>
        </div>
      )}
    </div>
  );
}

export function WebNav({ me, reload }: { me: Me; reload: () => void }) {
  const [rank, setRank] = useState<number | null>(null);
  useEffect(() => {
    api<{ userId: number; rank: number }[]>('/leaderboard?period=week')
      .then((rows) => setRank(rows.find((row) => row.userId === me.user.id)?.rank ?? null))
      .catch(() => setRank(null));
  }, [me.user.id]);
  return (
    <>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[1200px] items-center gap-x-6 px-4 py-3 sm:px-6">
          <Link to="/" aria-label="OOPS.Grind home"><Logo compact /></Link>
          <nav aria-label="Main" className="hidden items-center gap-1 sm:flex">
            {SECTIONS.map((link) => (
              <NavLink key={link.to} to={link.to} end={link.to === '/'} className={({ isActive }) => `lift flex min-h-10 items-center gap-2 rounded-full px-4 font-bold ${isActive ? 'bg-lime text-ink' : 'text-muted hover:text-text'}`}>{link.label}{link.to === '/leaderboard' && rank && <span className="num rounded-full bg-card-2 px-2 text-xs text-text">#{rank}</span>}</NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Search />
            <BellMenu unread={me.unreadAnnouncements} onSeen={reload} />
            <span className="flex h-9 items-center gap-1 rounded-full bg-sun px-3 text-ink" aria-label={`Solve streak: ${me.streak} days`}>
              <Flame /><span className="num">{me.streak}</span>
            </span>
            <AvatarMenu me={me} />
          </div>
        </div>
      </header>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 grid auto-cols-fr grid-flow-col border-t border-line bg-card sm:hidden">
        {SECTIONS.map((link) => (
          <NavLink key={link.to} to={link.to} end={link.to === '/'} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-xs font-bold ${isActive ? 'text-lime' : 'text-muted'}`}>
            <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{link.icon}</svg>
            {link.short}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
