import Image from "next/image";

export function hasCitrusCover(title?: string) {
  return !!title && /脐橙|navel oranges?\b/i.test(title);
}

export function SurveyCitrus({ className }: { className?: string }) {
  return (
    <Image unoptimized aria-hidden alt="" src="/images/survey-citrus.svg"
      width={300} height={180} className={className} />
  );
}
