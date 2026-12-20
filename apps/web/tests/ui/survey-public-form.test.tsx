import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PublicSurveyForm } from '@/components/survey/live/public-survey-form';
import { GUEST_SURVEYS_STORAGE_KEY } from '@/lib/guest-workspace-store';
const request=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/survey/runtime-client',()=>({surveyRequest:request}));
const published={id:'survey',title:'匿名调研',version:1,expiresAt:'2026-12-01T00:00:00.000Z',questions:[{id:'multi',title:'选择工具',type:'multi',chapterId:'general',order:1,required:true,options:['工具甲','工具乙']}]};
beforeEach(()=>request.mockReset());
describe('public survey submission',()=>{
 it.each([
  [undefined, 'citrus'],
  [{ theme: 'team', plain: false }, 'team'],
 ] as const)('matches the designer cover for a citrus survey with appearance %j', async (appearance, art) => {
  const title = '赣南脐橙消费调研';
  request.mockResolvedValueOnce({ ...published, title, appearance });
  const { container } = render(<PublicSurveyForm token="public-token" />);
  await screen.findByRole('heading', { name: title });
  expect(container.querySelector('header img')).toHaveAttribute('src', `/images/survey-${art}.svg`);
 });
 it('renders frozen success Markdown without executable HTML after a prior browser submission',async()=>{
  request.mockResolvedValueOnce({...published,alreadySubmitted:true,successMessageMarkdown:'# 感谢参与\n\n**我们已收到反馈**\n<script>alert(1)</script>\n[危险](javascript:alert(1))'});
  const {container}=render(<PublicSurveyForm token="public-token"/>);
  expect(await screen.findByRole('heading',{name:'感谢参与'})).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('我们已收到反馈');
  expect(screen.queryByRole('button',{name:'提交答卷'})).not.toBeInTheDocument();
  expect(container.querySelector('script')).toBeNull();
  expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
 });
 it('requires at least one answer for a required multi-choice question before submitting',async()=>{
  request.mockResolvedValue(published);
  render(<PublicSurveyForm token="public-token"/>);
  await screen.findByRole('checkbox',{name:'工具甲'});
  fireEvent.submit(screen.getByRole('button',{name:'提交答卷'}).closest('form')!);
  await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent(/必答|至少|请选择/));
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/提交成功/)).not.toBeInTheDocument();
 });
 it('keeps answers after a rejected submission and shows success only after the retry response',async()=>{
  request.mockResolvedValueOnce(published).mockRejectedValueOnce(new Error('暂时无法提交，请重试'));
  render(<PublicSurveyForm token="public-token"/>);
  fireEvent.click(await screen.findByRole('checkbox',{name:'工具甲'}));
  fireEvent.click(screen.getByRole('button',{name:'提交答卷'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('暂时无法提交');
  expect(screen.getByRole('checkbox',{name:'工具甲'})).toBeChecked();
  expect(screen.queryByText(/提交成功/)).not.toBeInTheDocument();
  let resolve!:(value:unknown)=>void;request.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
  fireEvent.click(screen.getByRole('button',{name:'提交答卷'}));
  expect(screen.getByRole('button',{name:'正在提交…'})).toBeDisabled();
  expect(screen.queryByText(/提交成功/)).not.toBeInTheDocument();
  resolve({accepted:true});
  expect(await screen.findByRole('status')).toHaveTextContent('提交成功');
  const first=request.mock.calls[1]!,retry=request.mock.calls[2]!;
  expect(first[0]).toBe('/public/surveys/public-token/responses');
  expect(first[1]).toMatchObject({method:'POST',sessionToken:null,body:{answers:[{questionId:'multi',value:['工具甲']}]}});
  expect(retry[1].body.submissionId).toBe(first[1].body.submissionId);
 });
});

it('recovers a failed read and accepts a corrected answer without an empty final page', async () => {
  const pageBreak = { ...published.questions[0], id: 'end', type: 'page_break' };
  request.mockRejectedValueOnce(new Error('暂时不可用'))
    .mockResolvedValueOnce({ ...published, questions: [...published.questions, pageBreak] })
    .mockResolvedValueOnce({ accepted: true });
  render(<PublicSurveyForm token="public-token"/>);
  fireEvent.click(await screen.findByRole('button', { name: '重试' }));
  const submit = await screen.findByRole('button', { name: '提交答卷' });
  fireEvent.click(submit);
  expect(await screen.findByRole('alert')).toHaveTextContent('必答');
  fireEvent.click(screen.getByRole('checkbox', { name: '工具甲' }));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(submit);
  expect(await screen.findByRole('status')).toHaveTextContent('提交成功');
});

it('counts only valid visible answers, retains previous pages and drops hidden answers on submission', async () => {
  const base = published.questions[0]!;
  request.mockResolvedValueOnce({
    ...published, anonymity: "anonymous",
    questions: [
      { ...base, type: "description", id: "intro", title: "本次调研", required: false },
      base,
      { ...base, type: "page_break", id: "break", required: false },
      { ...base, type: "short", id: "feedback", title: "使用体验",
        config: { visibleWhen: [{ questionId: "multi", operator: "includes", value: "工具甲" }] } },
      { ...base, type: "email", id: "contact", title: "联系邮箱", required: false },
    ],
  }).mockResolvedValueOnce({ accepted: true });
  render(<PublicSurveyForm token="public-token" />);
  expect(await screen.findByText("匿名填写")).toBeVisible();
  const progress = screen.getByRole("progressbar", { name: "填写进度" });
  expect(progress).toHaveAttribute("aria-valuenow", "0");
  expect(progress).toHaveAttribute("aria-valuemax", "2");
  fireEvent.click(screen.getByRole("checkbox", { name: "工具甲" }));
  expect(progress).toHaveAttribute("aria-valuemax", "3");
  expect(progress).toHaveAttribute("aria-valuenow", "1");
  expect(screen.getByText("还剩 1 道必答题")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));
  fireEvent.change(screen.getByLabelText("使用体验"), { target: { value: "例子" } });
  fireEvent.change(screen.getByLabelText("联系邮箱"), { target: { value: "broken" } });
  expect(progress).toHaveAttribute("aria-valuenow", "2");
  fireEvent.change(screen.getByLabelText("联系邮箱"), { target: { value: "" } });
  expect(progress).toHaveAttribute("aria-valuenow", "2");
  fireEvent.click(screen.getByRole("button", { name: "上一页" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "工具甲" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "工具乙" }));
  expect(progress).toHaveAttribute("aria-valuenow", "1");
  expect(progress).toHaveAttribute("aria-valuemax", "2");
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));
  expect(screen.queryByLabelText("使用体验")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "提交答卷" }));
  await screen.findByRole("status");
  expect(request.mock.calls[1]![1].body.answers).not.toContainEqual(expect.objectContaining({ questionId: "feedback" }));
});

it('does not carry over the previous response when the link changes', async () => {
  request.mockResolvedValueOnce(published).mockResolvedValueOnce({ ...published, title: "新问卷" });
  const { rerender } = render(<PublicSurveyForm token="first" />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "工具甲" }));
  rerender(<PublicSurveyForm token="second" />);
  await screen.findByText("新问卷");
  expect(screen.getByRole("checkbox", { name: "工具甲" })).not.toBeChecked();
});

it('shows the local guest mode without assuming anonymous participation', async () => {
  const token = 'guest-tok-identified';
  localStorage.setItem(GUEST_SURVEYS_STORAGE_KEY, JSON.stringify([{
    id: 'guest-survey-demo', title: '客户回访', anonymity: 'identified',
    publication: {
      ...published, token, status: 'collecting',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    },
  }]));
  try {
    render(<PublicSurveyForm token={token} />);
    expect(await screen.findByText("非匿名填写")).toBeVisible();
    expect(request).not.toHaveBeenCalled();
  } finally {
    localStorage.removeItem(GUEST_SURVEYS_STORAGE_KEY);
  }
});
