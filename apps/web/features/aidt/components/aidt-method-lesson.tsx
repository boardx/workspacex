"use client";

import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { methodLessons } from "../lib/aidt-method-lessons";

export function AidtMethodLesson({ stage }: { stage: number }) {
  const lessons = methodLessons.filter(lesson => lesson.stage === stage);
  if (!lessons.length) return null;
  return <Dialog>
    <DialogTrigger asChild>
      <button type="button" className="mt-2 rounded-lg border border-border bg-background px-3 py-1.5 font-semibold text-card-foreground">💡 本步方法微课</button>
    </DialogTrigger>
    <DialogContent className="max-h-[80vh] overflow-y-auto">
      <DialogTitle>本步方法微课</DialogTitle>
      <DialogDescription>第 {String(stage).padStart(2, "0")} 步的小组练习</DialogDescription>
      {lessons.map(lesson => <section key={lesson.title} className="space-y-2">
        <h3 className="font-semibold">{lesson.title}</h3>
        <p>{lesson.goal}</p>
        <ol className="list-decimal space-y-1 pl-5">{lesson.steps.map(step => <li key={step}>{step}</li>)}</ol>
        <p className="text-muted-foreground">常见误区：{lesson.pitfall}</p>
      </section>)}
    </DialogContent>
  </Dialog>;
}
