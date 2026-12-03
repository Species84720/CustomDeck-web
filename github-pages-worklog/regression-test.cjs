const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(__dirname + '/app.js', 'utf8');
function element(tag = 'input') {
  return { tagName: tag.toUpperCase(), value: '', checked: false, innerHTML: '', hidden: true, style: {}, dataset: {}, children: [], listeners: {},
    appendChild(child) { this.children.push(child); }, addEventListener(event, callback) { this.listeners[event] = callback; },
    showModal() { this.open = true; }, close() { this.open = false; } };
}
const elements = {};
const context = vm.createContext({ console, Date, Set, Map, Number, String, Array, Object, JSON, crypto: require('node:crypto').webcrypto,
  WORKLOG_GROUP_PREFIX: 'GROUP:', document: { createElement: element }, requestAnimationFrame(callback) { callback(); },
  el: new Proxy(elements, { get(target, key) { return target[key] ||= element(); } }),
  currentUser: { uid: 'fixture' }, db: {}, cfg: {}, allEntries: [], jiraIssueCache: [], linkedJiraIssues: {}, jiraIssueSummaryByKey: {}, jiraIssueTypeByKey: {},
  userJiraSettings: { storyPointsFieldId: 'customfield_10036' },
  currentPbiDraftFields: null, currentPbiIssueType: '', currentPbiClassification: '',
  liveRefreshPromise: null, hasReadyJiraSettings() { return true; }, refreshCurrentDate() {},
  async fetchJiraSprints() { return false; }, async fetchJiraIssues() { return context.issuesChanged; },
  async refreshLinkedJiraIssues() { return false; }, updateSprintAutoOption() {}, render() { context.redraws++; },
  getPbiDraftUrl() { return ''; }, renderPbiHistory() {}, updatePbiStatus() {},
  renderPbiDraftForm() { context.el.pbiEditorSection.hidden = false; },
  normalizeLocation() { return 'work'; }, isTimeslotTag() { return false; }, validateRange() { return ''; },
  serverTimestamp() { return 'now'; }, doc(...args) { return args; }, async setDoc(path, entry) { context.saved = entry; },
  async loadEntries() {}, toast() {}, jiraDetailText(value) { return String(value || ''); },
  async jiraWorkerFetch() { throw new Error('Unexpected Jira request'); }
});
function load(name) {
  const start = source.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm'));
  assert.ok(start >= 0, name);
  const tail = source.slice(start);
  const next = tail.slice(1).search(/^(?:async )?function /m);
  vm.runInContext(next < 0 ? tail : tail.slice(0, next + 1), context);
}
['isJiraIssueKey', 'isWorklogGroupKey', 'worklogGroupLabel', 'formatWorklogGroup', 'normalizeLinkedIssueValue', 'linkedIssueKey', 'linkedIssueDisplayLabel', 'isRealJiraIssueValue',
  'saveEntry', 'moveNewBlockJiraIssueToInProgress', 'jiraIssueStoryPoints', 'jiraIssueStatus', 'normalizeJiraIssue', 'rememberLinkedJiraIssue', 'cachedJiraIssue',
  'pbiFieldLabel', 'createPbiField', 'openPbiCreatorDialog', 'refreshLiveData',
  'mins', 'isBackgroundSlot', 'mergeTimeRanges', 'unrecordedTimeRanges', 'quickBlockDefaults',
  'closestFibonacciEstimate', 'isBufferIssue', 'worklogEstimateForIssue', 'sprintEstimateComparison',
  'sprintIssueGroupRank', 'compareSprintIssueGroups'].forEach(load);
(async () => {
  assert.equal(await context.moveNewBlockJiraIssueToInProgress('CPM-999'), false);
  assert.equal(context.jiraIssueStoryPoints({ storyPoints: 0 }), '0');
  context.rememberLinkedJiraIssue({ key: 'CPM-999', fields: { summary: 'Outside sprint', customfield_10036: 8, status: { name: 'Backlog' } } });
  assert.equal(context.jiraIssueStoryPoints(context.cachedJiraIssue('CPM-999')), '8');
  assert.equal(context.jiraIssueCache.length, 0, 'Linked issues must not become active sprint issues');
  context.openPbiCreatorDialog();
  assert.equal(context.currentPbiIssueType, 'Story');
  assert.equal(context.el.pbiEditorSection.hidden, false, 'Manual editor is available immediately');
  const goal = context.createPbiField('use_case_goal', 'Short goal').children[0];
  assert.equal(goal.tagName, 'TEXTAREA');
  goal.scrollHeight = 240;
  goal.listeners.input();
  assert.equal(goal.style.height, '240px');
  context.el.task.value = 'Internal work'; context.el.date.value = '2026-10-21'; context.el.start.value = '09:00';
  context.el.end.value = '10:00'; context.el.jira.value = 'Research'; context.el.noJira.checked = true;
  await context.saveEntry({ preventDefault() {} });
  assert.equal(context.saved.jiraIssue, 'GROUP: Research');
  assert.equal(context.saved.noJira, true);
  assert.equal(context.saved.jiraLogged, false);
  context.redraws = 0;
  await context.refreshLiveData();
  assert.equal(context.redraws, 0, 'Unchanged data must not redraw');
  context.issuesChanged = true;
  await context.refreshLiveData();
  assert.equal(context.redraws, 1, 'Changed data must redraw');
  context.jiraIssueCache = [{ key: 'CPM-1', issuetype: 'Story', storyPoints: 5 }, { key: 'CPM-2', issuetype: 'Buffer', storyPoints: 6 }];
  assert.equal(context.closestFibonacciEstimate(10), 8);
  assert.equal(context.worklogEstimateForIssue('CPM-1', 2.5), 3);
  assert.equal(context.sprintEstimateComparison('CPM-1', 2.5).expected, 3);
  assert.equal(context.worklogEstimateForIssue('CPM-2', 5.5), 6);
  assert.equal(context.sprintEstimateComparison('CPM-1', 10).mismatch, true);
  context.jiraIssueCache[0].storyPoints = 8;
  assert.equal(context.sprintEstimateComparison('CPM-1', 10).mismatch, false);
  assert.equal(context.sprintEstimateComparison('CPM-2', 5.5).mismatch, false);
  context.jiraIssueCache[1].storyPoints = 5;
  assert.equal(context.sprintEstimateComparison('CPM-2', 5.5).mismatch, true);
  context.jiraIssueCache[1].storyPoints = '';
  assert.equal(context.sprintEstimateComparison('CPM-2', 5.5).mismatch, false, 'Missing estimate is not a numeric mismatch');
  context.jiraIssueCache[1].storyPoints = 0;
  assert.equal(context.worklogEstimateForIssue('CPM-2', 0.4), 0);
  assert.equal(context.sprintEstimateComparison('CPM-2', 0.4).mismatch, false);
  assert.equal(context.sprintEstimateComparison('GROUP: Food', 2).mismatch, false);
  const ordered = [
    ['GROUP: Food', [{ noJira: true }]], ['CPM-3', [{ jiraLogged: true }]], ['UNLINKED', [{}]],
    ['GROUP: Future', [{ noJira: false }]], ['CPM-4', [{ jiraLogged: false }, { jiraLogged: true }]]
  ].sort(context.compareSprintIssueGroups);
  assert.deepEqual(ordered.map(([key]) => key), ['CPM-4', 'UNLINKED', 'CPM-3', 'GROUP: Future', 'GROUP: Food']);
  const slot = (start, end) => ({ start, end, isBackgroundSlot: true });
  const gapEntries = [slot('07:00', '12:00'), slot('11:00', '16:00'),
    { start: '08:00', end: '09:00' }, { start: '08:45', end: '10:00' }, { start: '12:00', end: '13:00', noJira: true }];
  assert.equal(JSON.stringify(context.unrecordedTimeRanges(gapEntries)), JSON.stringify([[420, 480], [600, 720], [780, 960]]));
  assert.equal(JSON.stringify(context.unrecordedTimeRanges(gapEntries, 690)), JSON.stringify([[420, 480], [600, 690]]));
  assert.equal(context.unrecordedTimeRanges(gapEntries, 0).length, 0, 'Future hours are not missing time');
  assert.equal(context.unrecordedTimeRanges([{ start: '09:00', end: '10:00' }]).length, 0, 'No schedule means no inferred gaps');
  const daily = context.quickBlockDefaults('daily', '2026-10-21');
  assert.equal(daily.task, 'Daily'); assert.equal(daily.start, '08:45'); assert.equal(daily.noJira, true);
  assert.equal(context.quickBlockDefaults('food', '2026-10-21').jiraIssue, 'GROUP: Food');
  assert.equal(context.quickBlockDefaults('invalid', '2026-10-21'), null);
  ['escapeHtml', 'effortPointsLabel', 'renderSprintView', 'openQuickBlock'].forEach(load);
  context.el.sprintView.querySelectorAll = () => [];
  context.resolveSprintSelection = () => ({ mode: 'manual', sprint: { name: 'Fixture sprint', start: '2026-10-06', end: '2026-10-26' } });
  context.durLabel = minutes => minutes + 'm';
  context.sprintIssueColor = () => '#000';
  context.linkedIssueSummaryLabel = key => key;
  context.jiraIssueStatusBadge = () => '';
  context.jiraIssueSummaryByKey = { 'CPM-1': 'Story', 'CPM-3': 'Logged story' };
  const row = (jiraIssue, extra = {}) => ({ id: jiraIssue || 'internal', jiraIssue, task: 'Activity', date: '2026-10-20', start: '09:00', end: '10:30', ...extra });
  context.selectedSprintEntries = () => [row('GROUP: Food', { noJira: true }), row('CPM-3', { jiraLogged: true }), row(''), row('GROUP: Future'), row('CPM-1', { start: '05:00', end: '20:00' }), row('', { noJira: true })];
  context.jiraIssueCache[0].storyPoints = 5;
  context.renderSprintView();
  const html = context.el.sprintView.innerHTML;
  assert.ok(html.includes('has-estimate-mismatch'));
  assert.ok(html.includes('Fibonacci effort is 8 pt; Jira estimate is 5 pt.'));
  const expectedKeys = ['CPM-1', 'UNLINKED', 'CPM-3', 'GROUP: Future', 'GROUP: Food', '__internal__'];
  const offsets = expectedKeys.map(key => html.indexOf("data-sprint-issue='" + key + "'"));
  assert.ok(offsets.every((offset, index) => offset >= 0 && (!index || offset > offsets[index - 1])), 'Rendered cards follow the requested six-category order');
  context.el.dayPicker.value = '2026-10-21';
  context.openEditor = (entry, defaults) => { context.opened = { entry, defaults }; };
  context.openQuickBlock('food');
  assert.equal(context.opened.defaults.task, 'Food');
  assert.equal(context.opened.defaults.end, '12:30');
  context.allEntries = [{ id: 'existing-daily', date: '2026-10-21', task: 'Daily' }];
  context.openQuickBlock('daily');
  assert.equal(context.opened.entry.id, 'existing-daily', 'Preset opens an existing activity instead of duplicating it');
  console.log('Passed: outside-sprint status guard and estimate cache, zero estimate, manual PBI editor, growing goal textarea, non-loggable group storage and redraw only on change.');
  console.log('Passed: Fibonacci mismatch, Buffer rounding, sprint priority order, editable Daily/Food presets and gaps without double-counting overlaps or future hours.');
  const { annualIncomeTax, overtimeDefaults, overtimeLedger, overtimePay, overtimeRows, overtimeWeeks, parseWorkbookShifts, presetTaxBands } = await import('./overtime.mjs');
  load('currentSprintOvertimeRows');
  context.overtimeRows = overtimeRows;
  context.minToTime = minutes => String(minutes);
  const sprintShift = (date, extra = {}) => ({ date, start: '18:00', end: '20:00', isOvertime: true, ...extra });
  context.allEntries = [sprintShift('2026-11-29'), sprintShift('2026-11-30'), sprintShift('2026-12-15'), sprintShift('2026-12-03', { end: '' })];
  context.workbookOvertimeShifts = [sprintShift('2026-11-30', { workbookShift: true }), sprintShift('2026-12-14', { workbookShift: true })];
  const sprintRows = context.currentSprintOvertimeRows({ start: '2026-11-30', end: '2026-12-14' });
  assert.deepEqual(sprintRows.map(row => [row.date, row.minutes]), [['2026-11-30', 120], ['2026-12-14', 120]]);
  const workbookShift = { date: '2025-07-16', start: '18:00', end: '20:00', location: 'work' };
  assert.deepEqual(parseWorkbookShifts([workbookShift, workbookShift]), [workbookShift]);
  assert.throws(() => parseWorkbookShifts([{ ...workbookShift, date: '2025-02-31' }]), /Invalid workbook shift/);
  const overlap = overtimeRows([
    { ...workbookShift, workbookShift: true, isOvertime: true },
    { ...workbookShift, location: 'home', isOvertime: true }
  ], context.isBackgroundSlot, context.mins, String);
  assert.equal(overlap.length, 1);
  assert.equal(overlap[0].location, 'home');
  const singleBands = presetTaxBands('2026-12');
  assert.equal(annualIncomeTax(12000, singleBands), 0);
  assert.equal(annualIncomeTax(16000, singleBands), 600);
  assert.equal(annualIncomeTax(60000, singleBands), 11600);
  assert.equal(overtimePay(60, { overtime: 100, taxable: 60000, taxBands: singleBands }).tax, 35);
  assert.equal(overtimePay(60, { overtime: 200, taxable: 58800, taxBands: singleBands }).tax, 60);
  assert.equal(overtimePay(60, { overtime: 100, taxable: 11400, taxBands: singleBands }).tax, 7.5);
  assert.deepEqual(presetTaxBands('2027-01', 'parent1').limits, [16000, 24500, 60000]);
  const custom = { limits: [10000, 15000, 50000], percentages: [0, 10, 20, 30] };
  const profileHistory = { '2026-12': { salary: 31000, projectPercent: 0, taxProfile: 'parent1' }, '2027-02': { taxProfile: 'custom', taxBands: custom } };
  const inherited = overtimeDefaults('2027-01', profileHistory);
  assert.equal(inherited.salary, 31000);
  assert.equal(inherited.projectPercent, 0);
  assert.deepEqual(inherited.taxBands.limits, [16000, 24500, 60000]);
  assert.deepEqual(overtimeDefaults('2027-03', profileHistory).taxBands, custom);
  const settings = {
    '2026-12': { salary: 31200, approvedMinutes: 900 },
    '2027-01': { salary: 41600, approvedMinutes: 900, leaveMinutes: 60 }
  };
  const worked = new Map([['2026-12', 1020], ['2027-01', 840]]);
  const january = overtimeLedger('2027-01', worked, settings);
  assert.equal(january.previous.outgoing, 120);
  assert.equal(january.previous.pay.gross, 337.5);
  assert.equal(january.incoming, 120);
  assert.equal(january.leave, 60);
  assert.equal(january.used, 60);
  assert.equal(january.outgoing, 0);
  assert.equal(january.pay.gross, 450);
  assert.equal(january.pay.net, 337.5);
  const recordedOpening = overtimeLedger('2027-01', worked, {
    ...settings,
    '2027-01': { ...settings['2027-01'], openingMinutes: 0 }
  });
  assert.equal(recordedOpening.incoming, 0, 'An explicit zero overrides the previous month');
  assert.equal(recordedOpening.paid, 840);
  assert.equal(overtimeLedger('2027-03', worked, settings).rates.salary, 41600);
  assert.equal(overtimeLedger('2026-11', worked, settings).rates, null);
  settings['2027-01'].useCarry = false;
  const deferred = overtimeLedger('2027-03', worked, settings);
  assert.equal(deferred.outgoing, 60, 'Unused balance survives months without an approval');
  settings['2026-12'].carry = false;
  assert.equal(overtimeLedger('2027-01', worked, settings).incoming, 0);
  const shifts = overtimeRows([
    { date: '2026-12-06', start: '08:00', end: '12:00', isOvertime: true, isBackgroundSlot: true, location: 'work' },
    { date: '2026-12-06', start: '09:00', end: '10:30', tag: 'overtime', location: 'home' },
    { date: '2026-12-07', start: '09:00', end: '10:00', isOvertime: true },
    { date: '2026-12-07', start: '10:00', isOvertime: true }
  ], context.isBackgroundSlot, context.mins, String);
  assert.equal(shifts.filter(shift => shift.location === 'home').length, 1);
  const weeks = overtimeWeeks('2026-12', shifts);
  assert.deepEqual(weeks.slice(0, 2).map(week => [week.from, week.to, week.minutes]), [
    ['2026-12-01', '2026-12-06', 240], ['2026-12-07', '2026-12-13', 60]
  ]);
  assert.equal(weeks.at(-1).to, '2026-12-31');
  console.log('Passed: overtime approvals, carry-over, leave, salary changes across years, overlap handling and Monday-based totals.');
  if (process.argv[2]) {
    const log = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
    const snapshot = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Malta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(log.exportedAt));
    const snapshotDate = snapshot.slice(0, 10);
    const snapshotMinutes = context.mins(snapshot.slice(11, 16));
    const days = [...new Set(log.entries.map(entry => entry.date))].sort();
    const results = days.map(date => {
      const entries = log.entries.filter(entry => entry.date === date);
      const gaps = context.unrecordedTimeRanges(entries, date < snapshotDate ? 1440 : (date === snapshotDate ? snapshotMinutes : 0));
      return { date, gapMinutes: gaps.reduce((sum, [start, end]) => sum + end - start, 0),
        gaps: gaps.map(([start, end]) => [start, end].map(value => String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0')).join('–')) };
    });
    console.log(JSON.stringify({ entryCount: log.entries.length, activityCount: log.entries.filter(entry => !context.isBackgroundSlot(entry)).length, days: results }, null, 2));
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
