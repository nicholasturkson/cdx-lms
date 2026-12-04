import React, {useCallback, useEffect, useState} from 'react';
import {
  BookMarked,
  BookOpen,
  CheckCircle2,
  Lock,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  type AuthUser,
  type ClassCurriculum,
  type LearningResource,
  type LibraryBook,
  type LibraryLoan,
  type School,
  type SchoolLevel,
  type Student,
  type StudentRestriction,
  isLeadershipRole,
} from '../../shared/types';
import {CurriculumBadge} from '../components/CurriculumBadge';
import {apiJson} from '../lib/api';

export const LibraryView: React.FC<{
  user: AuthUser;
  school: School;
  restrictions: StudentRestriction[];
}> = ({user, school, restrictions}) => {
  const [tab, setTab] = useState<'catalogue' | 'loans' | 'sheets'>('catalogue');
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [loans, setLoans] = useState<LibraryLoan[]>([]);
  const [resources, setResources] = useState<LearningResource[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedResource, setSelectedResource] = useState<LearningResource | null>(null);
  const [search, setSearch] = useState('');
  const [curriculumFilter, setCurriculumFilter] = useState<'' | ClassCurriculum>('');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Add Book Form
  const [bookTitle, setBookTitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState('');
  const [bookIsbn, setBookIsbn] = useState('');
  const [bookCategory, setBookCategory] = useState<LibraryBook['category']>('Textbook');
  const [bookCurriculum, setBookCurriculum] = useState<ClassCurriculum>(
    school.curriculumTrack.startsWith('TVET') || school.levels.includes('TVET')
      ? 'TVET/Vocational'
      : school.curriculumTrack.startsWith('Ghana National')
        ? 'GES'
        : 'International',
  );
  const [bookLevel, setBookLevel] = useState<SchoolLevel>(school.levels[0] ?? 'JHS');
  const [bookSubject, setBookSubject] = useState('Core Mathematics');
  const [bookCopies, setBookCopies] = useState(10);
  const [bookShelf, setBookShelf] = useState('A1');

  // Issue Loan Form
  const [loanBookId, setLoanBookId] = useState('');
  const [loanStudentId, setLoanStudentId] = useState('');
  const [loanDueDate, setLoanDueDate] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));

  // Add Study Sheet Form
  const [resTitle, setResTitle] = useState('');
  const [resSubject, setResSubject] = useState('Core Mathematics');
  const [resLevel, setResLevel] = useState<SchoolLevel>(school.levels[0] ?? 'JHS');
  const [resSummary, setResSummary] = useState('');
  const [resBody, setResBody] = useState('');

  const canManageLibrary = isLeadershipRole(user.role) || user.role === 'teacher';
  const studentLibraryBlocked =
    user.role === 'student' &&
    restrictions.some(
      (r) => r.isActive && user.linkedStudentIds.includes(r.studentId) && (r.blockLibrary || r.blockPortal),
    );
  const blockingRestriction =
    user.role === 'student'
      ? restrictions.find(
          (r) => r.isActive && user.linkedStudentIds.includes(r.studentId) && (r.blockLibrary || r.blockPortal),
        )
      : undefined;

  const loadAll = useCallback(async () => {
    if (studentLibraryBlocked) {
      setBooks([]);
      setLoans([]);
      setResources([]);
      return;
    }

    const [booksRes, loansRes, sheetRes, stuRes] = await Promise.all([
      apiJson<LibraryBook[]>('/api/library/books', {schoolId: school.id, cacheKey: 'library_books'}),
      apiJson<LibraryLoan[]>('/api/library/loans', {schoolId: school.id, cacheKey: 'library_loans'}),
      apiJson<LearningResource[]>('/api/p2/resources', {schoolId: school.id, cacheKey: 'p2_resources'}),
      canManageLibrary
        ? apiJson<Student[]>('/api/students', {schoolId: school.id, cacheKey: 'students'})
        : Promise.resolve({data: [] as Student[]}),
    ]);

    setBooks(booksRes.data);
    setLoans(loansRes.data);
    setResources(sheetRes.data);
    if (canManageLibrary) {
      setStudents(stuRes.data);
      if (!loanStudentId && stuRes.data[0]) setLoanStudentId(stuRes.data[0].id);
    }
    if (!loanBookId && booksRes.data.find((b) => b.availableCopies > 0)) {
      setLoanBookId(booksRes.data.find((b) => b.availableCopies > 0)?.id ?? '');
    }
  }, [school.id, canManageLibrary, studentLibraryBlocked, loanBookId, loanStudentId]);

  useEffect(() => {
    loadAll().catch(() => {});
  }, [loadAll]);

  const handleAddBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson('/api/library/books', {
        method: 'POST',
        body: {
          isbn: bookIsbn,
          title: bookTitle,
          author: bookAuthor,
          category: bookCategory,
          curriculum: bookCurriculum,
          level: bookLevel,
          subject: bookSubject,
          totalCopies: Number(bookCopies),
          shelfCode: bookShelf,
        },
      });
      setStatusMsg(`Added "${bookTitle}" (${bookCopies} copies) to the school library catalogue.`);
      setBookTitle('');
      setBookAuthor('');
      setBookIsbn('');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add library book');
    }
  };

  const handleIssueLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson('/api/library/loans', {
        method: 'POST',
        body: {
          bookId: loanBookId || books.find((b) => b.availableCopies > 0)?.id,
          studentId: loanStudentId || students[0]?.id,
          dueDate: loanDueDate,
        },
      });
      setStatusMsg('Library copy issued and availability count updated.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to issue library loan');
    }
  };

  const handleReturnLoan = async (loanId: string) => {
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson(`/api/library/loans/${loanId}/return`, {method: 'PATCH'});
      setStatusMsg('Book marked as returned and shelf stock restored.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record return');
    }
  };

  const handleAddResource = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson('/api/p2/resources', {
        method: 'POST',
        body: {
          level: resLevel,
          subject: resSubject,
          title: resTitle,
          summary: resSummary,
          contentMarkdown: resBody,
        },
      });
      setStatusMsg(`Published offline-ready study sheet "${resTitle}".`);
      setResTitle('');
      setResSummary('');
      setResBody('');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save study sheet');
    }
  };

  const filteredBooks = books.filter((b) => {
    if (curriculumFilter && b.curriculum !== curriculumFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      b.title.toLowerCase().includes(q) ||
      b.author.toLowerCase().includes(q) ||
      b.subject.toLowerCase().includes(q) ||
      b.shelfCode.toLowerCase().includes(q)
    );
  });

  if (studentLibraryBlocked && blockingRestriction) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 p-6 sm:p-8 space-y-3">
        <div className="flex items-center gap-2.5 text-red-900 dark:text-red-200">
          <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
          <h1 className="text-lg font-bold">School Library Access Restricted</h1>
        </div>
        <p className="text-sm text-red-800 dark:text-red-300">{blockingRestriction.reason}</p>
        <div className="text-xs font-mono text-red-700 dark:text-red-400">
          Hold Category: {blockingRestriction.category.replace('_', ' ')} · Issued by {blockingRestriction.restrictedByName}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">School Library & Study Vault</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Physical textbooks (GES, International &amp; TVET/Vocational tracks), pupil borrowing &amp; returns, and offline-cached revision sheets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('catalogue')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] whitespace-nowrap ${
              tab === 'catalogue' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            Book Catalogue ({books.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('loans')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] whitespace-nowrap ${
              tab === 'loans' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <BookMarked className="w-3.5 h-3.5" aria-hidden="true" />
            Borrowing & Returns ({loans.filter((l) => l.status === 'borrowed').length})
          </button>
          <button
            type="button"
            onClick={() => setTab('sheets')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] whitespace-nowrap ${
              tab === 'sheets' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Offline Study Sheets ({resources.length})
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {tab === 'catalogue' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className={`${canManageLibrary ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-4`}>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-3.5" aria-hidden="true" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search title, author, subject, or shelf code..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] pl-10 pr-4 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <select
                value={curriculumFilter}
                onChange={(e) => setCurriculumFilter(e.target.value as '' | ClassCurriculum)}
                aria-label="Filter library by curriculum"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                <option value="">All Curricula</option>
                <option value="GES">GES Curriculum</option>
                <option value="International">International</option>
                <option value="TVET/Vocational">TVET / Vocational</option>
              </select>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="px-4 py-3">Title & Author</th>
                      <th className="px-4 py-3">Track & Level</th>
                      <th className="px-4 py-3">Shelf</th>
                      <th className="px-4 py-3 text-right">Available</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredBooks.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400 dark:text-slate-500">
                          No books match your search.
                        </td>
                      </tr>
                    ) : (
                      filteredBooks.map((book) => (
                        <tr key={book.id} className="hover:bg-slate-50 dark:bg-[#161F33]">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-white">{book.title}</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                              {book.author} · {book.category} · {book.subject}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <CurriculumBadge curriculum={book.curriculum} />
                              <span className="text-xs text-slate-600 dark:text-slate-300">{book.level}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-200">{book.shelfCode}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                            <span className={book.availableCopies > 0 ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-700 dark:text-red-400'}>
                              {book.availableCopies}
                            </span>
                            <span className="text-slate-400 dark:text-slate-500"> / {book.totalCopies}</span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {canManageLibrary && (
            <form onSubmit={handleAddBook} className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 self-start">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Add Book to Catalogue</h2>
              <input
                type="text"
                required
                value={bookTitle}
                onChange={(e) => setBookTitle(e.target.value)}
                placeholder="Book Title"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px] dark:bg-slate-900 dark:text-white"
              />
              <input
                type="text"
                required
                value={bookAuthor}
                onChange={(e) => setBookAuthor(e.target.value)}
                placeholder="Author / Publisher"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px] dark:bg-slate-900 dark:text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={bookCurriculum}
                  onChange={(e) => setBookCurriculum(e.target.value as ClassCurriculum)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm min-h-[42px]"
                >
                  <option value="GES">GES Track</option>
                  <option value="International">International</option>
                  <option value="TVET/Vocational">TVET / Vocational</option>
                </select>
                <select
                  value={bookLevel}
                  onChange={(e) => setBookLevel(e.target.value as SchoolLevel)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm min-h-[42px]"
                >
                  <option value="KG">KG</option>
                  <option value="Primary">Primary</option>
                  <option value="JHS">JHS</option>
                  <option value="SHS">SHS</option>
                  <option value="TVET">TVET / Vocational</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={bookCategory}
                  onChange={(e) => setBookCategory(e.target.value as LibraryBook['category'])}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm min-h-[42px]"
                >
                  <option value="Textbook">Textbook</option>
                  <option value="Past Papers">Past Papers</option>
                  <option value="Storybook">Storybook</option>
                  <option value="Reference">Reference</option>
                </select>
                <input
                  type="text"
                  required
                  value={bookSubject}
                  onChange={(e) => setBookSubject(e.target.value)}
                  placeholder="Subject"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={bookIsbn}
                  onChange={(e) => setBookIsbn(e.target.value)}
                  placeholder="ISBN"
                  className="col-span-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-xs font-mono min-h-[42px]"
                />
                <input
                  type="text"
                  required
                  value={bookShelf}
                  onChange={(e) => setBookShelf(e.target.value)}
                  placeholder="Shelf"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-xs font-mono min-h-[42px]"
                />
                <input
                  type="number"
                  min={1}
                  max={500}
                  required
                  value={bookCopies}
                  onChange={(e) => setBookCopies(Number(e.target.value))}
                  placeholder="Copies"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-xs font-mono min-h-[42px]"
                />
              </div>
              <button
                type="submit"
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px]"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Save Book Copy Stock
              </button>
            </form>
          )}
        </div>
      )}

      {tab === 'loans' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className={`${canManageLibrary ? 'lg:col-span-8' : 'lg:col-span-12'} rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-4 py-3">Book Title</th>
                    <th className="px-4 py-3">Pupil</th>
                    <th className="px-4 py-3">Borrowed / Due</th>
                    <th className="px-4 py-3">Status</th>
                    {canManageLibrary && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {loans.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400 dark:text-slate-500">
                        No library loans recorded yet.
                      </td>
                    </tr>
                  ) : (
                    loans.map((loan) => (
                      <tr key={loan.id} className="hover:bg-slate-50 dark:bg-[#161F33]">
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{loan.bookTitle}</td>
                        <td className="px-4 py-3">
                          <div className="text-slate-900 dark:text-white">{loan.studentName}</div>
                          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
                            {loan.studentCode} · {loan.className}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                          <div>Out: {loan.borrowedAt}</div>
                          <div>Due: {loan.dueDate}</div>
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold capitalize">
                          <span className={loan.status === 'returned' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                            {loan.status}
                          </span>
                        </td>
                        {canManageLibrary && (
                          <td className="px-4 py-3 text-right">
                            {loan.status !== 'returned' ? (
                              <button
                                type="button"
                                onClick={() => handleReturnLoan(loan.id)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:underline whitespace-nowrap"
                              >
                                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                Mark Returned
                              </button>
                            ) : (
                              <span className="text-xs font-mono text-slate-400 dark:text-slate-500">{loan.returnedAt}</span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {canManageLibrary && (
            <form onSubmit={handleIssueLoan} className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 self-start">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Issue Book to Pupil</h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Borrowing is automatically blocked if the pupil has an active Library or Portal restriction.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Book Copy</label>
                <select
                  value={loanBookId}
                  onChange={(e) => setLoanBookId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm min-h-[42px]"
                >
                  {books
                    .filter((b) => b.availableCopies > 0)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title} ({b.availableCopies} left)
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Pupil</label>
                <select
                  value={loanStudentId}
                  onChange={(e) => setLoanStudentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm min-h-[42px]"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.firstName} {s.lastName} ({s.studentCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Return Due Date</label>
                <input
                  type="date"
                  required
                  value={loanDueDate}
                  onChange={(e) => setLoanDueDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[42px] dark:bg-slate-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                disabled={books.filter((b) => b.availableCopies > 0).length === 0 || students.length === 0}
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="w-full rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px]"
              >
                Issue Library Loan
              </button>
            </form>
          )}
        </div>
      )}

      {tab === 'sheets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className={`${canManageLibrary ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-3`}>
            {resources.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedResource(r)}
                className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 hover:border-slate-400 transition-colors space-y-1"
              >
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                  <span>{r.level} · {r.subject}</span>
                  <span className="font-mono">{r.sizeKb} KB · Offline Cached</span>
                </div>
                <div className="text-base font-bold text-slate-900 dark:text-white">{r.title}</div>
                <p className="text-sm text-slate-600 dark:text-slate-300">{r.summary}</p>
              </button>
            ))}

            {selectedResource && (
              <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#161F33] p-5 space-y-2">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">
                  {selectedResource.level} · {selectedResource.subject} · {selectedResource.sizeKb} KB
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">{selectedResource.title}</h3>
                <pre className="whitespace-pre-wrap text-sm text-slate-800 dark:text-slate-100 font-sans leading-relaxed">
                  {selectedResource.contentMarkdown}
                </pre>
              </div>
            )}
          </div>

          {canManageLibrary && (
            <form onSubmit={handleAddResource} className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 self-start">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Publish Low-Data Study Sheet</h2>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={resLevel}
                  onChange={(e) => setResLevel(e.target.value as SchoolLevel)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[42px]"
                >
                  <option value="KG">KG</option>
                  <option value="Primary">Primary</option>
                  <option value="JHS">JHS</option>
                  <option value="SHS">SHS</option>
                  <option value="TVET">TVET / Vocational</option>
                </select>
                <input
                  type="text"
                  required
                  value={resSubject}
                  onChange={(e) => setResSubject(e.target.value)}
                  placeholder="Subject"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <input
                type="text"
                required
                value={resTitle}
                onChange={(e) => setResTitle(e.target.value)}
                placeholder="Resource Title"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px] dark:bg-slate-900 dark:text-white"
              />
              <input
                type="text"
                required
                value={resSummary}
                onChange={(e) => setResSummary(e.target.value)}
                placeholder="1-line summary"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px] dark:bg-slate-900 dark:text-white"
              />
              <textarea
                required
                rows={4}
                value={resBody}
                onChange={(e) => setResBody(e.target.value)}
                placeholder="Lightweight text/markdown revision notes..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-900 dark:text-white"
              />
              <button
                type="submit"
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px]"
              >
                Save Offline-Ready Sheet
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
};
