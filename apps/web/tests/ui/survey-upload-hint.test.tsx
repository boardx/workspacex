import {it,expect,vi} from 'vitest';
import {fireEvent,render,screen} from '@testing-library/react';
import {QuestionMaterial} from '@/components/survey/live/question-material';
it('shows configured file extensions before selection',()=>{
 render(<QuestionMaterial questionId="q" value={[]} onChange={vi.fn()} accept=".png,.jpg"/>);
 expect(screen.getByText(/\.png,\.jpg/)).toBeVisible();
});
it('explains an unsupported extension without uploading any bytes',()=>{
 const upload=vi.fn();
 render(<QuestionMaterial questionId="q" value={[]} onChange={vi.fn()} upload={upload} accept=".pdf"/>);
 fireEvent.change(screen.getByLabelText("选择文件"), { target: { files: [new File(["hello"],"notes.txt")] } });
 expect(screen.getByRole("alert")).toHaveTextContent(".pdf");
 expect(upload).not.toHaveBeenCalled();
});
