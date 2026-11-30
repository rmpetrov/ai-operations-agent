import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import EvaluationLab from '../src/EvaluationLab';
import { loadEvaluation } from '../src/evaluationLoader';
import { loadCatalogs, loadRecording } from '../src/loader';
import { evaluation } from './evaluations';
import { catalogs, recording } from './recordings';

vi.mock('../src/evaluationLoader');
vi.mock('../src/loader');
beforeEach(() => {
  vi.mocked(loadEvaluation).mockImplementation(async (id) => evaluation(id));
  vi.mocked(loadCatalogs).mockResolvedValue(catalogs);
  vi.mocked(loadRecording).mockResolvedValue(recording('triage_only'));
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  history.replaceState(null, '', '/');
});

it('renders actual rates, expected and observed classifications, populations and provenance', async () => {
  render(<EvaluationLab />);
  expect(screen.getByRole('status').textContent).toMatch(/Loading/);
  await screen.findByRole('heading', { name: 'Cross-queue triage results' });
  const metrics = screen.getByRole('table', { name: 'Quality metrics' });
  expect(within(metrics).getByRole('row', { name: /Proposed tool names/ }).textContent).toContain('39/40');
  expect(within(metrics).getByRole('row', { name: /Final model selection quality/ }).textContent).toContain(
    'N/A0 applicable',
  );
  fireEvent.change(screen.getByLabelText('Category', { exact: true }), { target: { value: 'security' } });
  const explorer = screen.getByRole('region', { name: 'Case explorer' });
  expect(
    within(explorer)
      .getAllByRole('option')
      .filter((o) => o.parentElement?.id === 'case-id'),
  ).toHaveLength(10);
  expect(within(explorer).getAllByText('access_denied')).toHaveLength(2);
  expect(explorer.textContent).toContain('Expected error handled');
  fireEvent.click(screen.getByText('Execution and security observations', { selector: 'summary' }));
  fireEvent.change(screen.getByLabelText('Measurement population'), { target: { value: 'answered_paths' } });
  expect(screen.getByRole('row', { name: /Physical business SELECTs/ }).textContent).toMatch(
    /25.*SQLite driver/,
  );
  fireEvent.click(screen.getByText('Methodology and provenance', { selector: 'summary' }));
  expect(screen.getByText('Original report SHA-256').nextElementSibling?.textContent).toBe(
    evaluation('triage').data.report_sha256,
  );
  expect(screen.getByText('Packaged projection SHA-256').nextElementSibling?.textContent).toBe(
    evaluation('triage').digest,
  );
  fireEvent.change(screen.getByLabelText('Evaluation cohort'), { target: { value: 'legacy' } });
  await screen.findByRole('heading', { name: 'Legacy evaluation results' });
  expect(screen.getByRole('row', { name: /Tool selection accuracy/ }).textContent).toContain('18/20');
  fireEvent.change(screen.getByLabelText('Case ID'), { target: { value: 'ambiguous-queue-name' } });
  expect(
    within(screen.getByRole('region', { name: 'Case explorer' })).getAllByText('needs_clarification'),
  ).toHaveLength(2);
  expect(screen.getByRole('region', { name: 'Gates by category' }).textContent).toMatch(/Task success9\/9/);
});

it('keeps a failed gate visible as a scored case and labels the unexpected error', async () => {
  const result = evaluation('triage');
  Object.assign(result.data.cases[0], {
    gate_passed: false,
    observed_status: 'error',
    observed_error: 'tool_unavailable',
  });
  vi.mocked(loadEvaluation).mockResolvedValueOnce(result);
  render(<EvaluationLab />);
  await screen.findByText('Gate failed');
  expect(screen.getByRole('region', { name: 'Case explorer' }).textContent).toContain('Unexpected error');
  expect(screen.getByText('Scenario gates passed').nextElementSibling?.textContent).toBe('31 / 32');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('clears success on selection, ignores late completion, and retries an asset error', async () => {
  render(<EvaluationLab />);
  await screen.findByText('Gate passed');
  let finish!: (result: ReturnType<typeof evaluation>) => void;
  vi.mocked(loadEvaluation).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const picker = screen.getByLabelText('Evaluation cohort');
  fireEvent.change(picker, { target: { value: 'legacy' } });
  expect(screen.queryByLabelText('Case ID')).toBeNull();
  expect(screen.getByRole('status').textContent).toContain('Loading');
  vi.mocked(loadEvaluation).mockRejectedValueOnce(new Error('private diagnostic'));
  fireEvent.change(picker, { target: { value: 'triage' } });
  await screen.findByRole('alert');
  await act(async () => finish(evaluation('legacy')));
  expect(screen.queryByLabelText('Case ID')).toBeNull();
  expect(screen.queryByText(/private diagnostic/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry evaluation' }));
  await screen.findByText('Gate passed');
});

it('can enter the lab directly while the replay catalog is unavailable, and restores cohort selection', async () => {
  history.replaceState(null, '', '/#evaluation-lab');
  render(<App />);
  await screen.findByText('Gate passed');
  expect(loadCatalogs).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Evaluation cohort'), { target: { value: 'legacy' } });
  await screen.findByRole('heading', { name: 'Legacy evaluation results' });
  vi.mocked(loadCatalogs).mockRejectedValueOnce(new Error());
  fireEvent.click(screen.getByRole('link', { name: 'Workspace' }));
  await screen.findByRole('alert');
  expect(document.activeElement?.id).toBe('workspace');
  fireEvent.click(screen.getByRole('link', { name: 'Evaluation Lab' }));
  await screen.findByRole('heading', { name: 'Legacy evaluation results' });
  expect(document.activeElement?.id).toBe('evaluation-lab');
  expect(loadEvaluation).toHaveBeenCalledTimes(2);
});
