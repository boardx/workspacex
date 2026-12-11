import ts from "typescript";
import { createHash } from "node:crypto";
export const SKILL_FILE_EDIT_PATH = "src/infrastructure/skill/pg-skill-file-edit-repository.ts";
// #3249 administrator content reads have no ACL object. Pin the reviewed SQL+arguments;
// changing reviewed surfaces requires an explicit boundary review, not a silent exemption.
// This is a structural regression boundary, not a formal proof against arbitrary malicious JavaScript.
const digest = value => createHash("sha256").update(value.replace(/\s+/g, " ").trim()).digest("hex");
const compact = node => node?.getText().replace(/\s+/g, "");
export function checkSkillFileEditBoundary(repository, useCase) {
  const errors = [], queries = [], methods = [], tenants = [];
  const ast = ts.createSourceFile("repo.ts", repository, ts.ScriptTarget.Latest, true);
  const classes = ast.statements.filter(ts.isClassDeclaration);
  if (classes.length !== 1 || classes[0].name?.text !== "PgSkillFileEditRepository") errors.push("only reviewed repository class allowed");
  for (const member of classes.flatMap(node => [...node.members])) {
    if (ts.isConstructorDeclaration(member) && compact(member) !== "constructor(privatereadonlydb:DatabasePort){}") errors.push("repository database must remain private readonly constructor injection");
    if (!ts.isConstructorDeclaration(member) && !ts.isMethodDeclaration(member)) errors.push("unreviewed repository member kind");
    if (member.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.StaticKeyword)) errors.push("static repository access path forbidden");
  }
  function visit(node) {
    if (ts.isMethodDeclaration(node)) methods.push(node.name.getText());
    if (ts.isPropertyDeclaration(node)) errors.push("unreviewed repository field/access path");
    if (ts.isCallExpression(node)) {
      if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "query") queries.push(node);
      if (compact(node.expression) === "this.db.withTenant") tenants.push(node);
      if (compact(node.expression)?.endsWith("withoutTenant")) errors.push("unscoped access forbidden");
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  if (JSON.stringify(methods) !== JSON.stringify(["read", "append"])) errors.push("only reviewed read and append methods allowed");
  if (tenants.length !== 1 || tenants.some(call => compact(call.arguments[0]) !== "toOrgId(input.orgId)")) errors.push("read requires the caller tenant session");
  if (queries.length || !repository.includes('import { readVisibleSkillFiles } from "../asset/pg-asset-file-repository";') ||
      !repository.includes("await readVisibleSkillFiles(session, input.skillId, input.versionId, input.actorId)"))
    errors.push("file reads must use the shared exact-version scope");
  const append = classes[0]?.members.find(m => m.name?.getText() === "append");
  if (compact(append?.body) !== '{thrownewSkillFileEditError("EDIT_READ_ONLY");}')
    errors.push("tenant snapshot writes are forbidden");
  const app = ts.createSourceFile("app.ts", useCase, ts.ScriptTarget.Latest, true);
  const functions = app.statements.filter(ts.isFunctionDeclaration);
  const exported = node => node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword);
  const exportedFunctions = functions.filter(exported).map(node => node.name?.text);
  if (JSON.stringify(exportedFunctions) !== JSON.stringify(["getSkillFileSnapshot", "saveSkillFiles"])) errors.push("only reviewed exported use cases allowed");
  for (const node of app.statements) {
    if (ts.isExportAssignment(node) || (ts.isExportDeclaration(node) && !node.isTypeOnly)) errors.push("unreviewed use-case runtime re-export");
    if (!exported(node) || ts.isFunctionDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) continue;
    if (ts.isClassDeclaration(node) && node.name?.text === "SkillFileEditError") {
      if (compact(node) !== 'exportclassSkillFileEditErrorextendsError{constructor(readonlycode:z.infer<typeofErrorCode>,readonlycurrentVersionId?:string){super(code);this.name="SkillFileEditError";}}') errors.push("only reviewed error class surface allowed");
      continue;
    }
    if (ts.isVariableStatement(node) && node.declarationList.declarations.length === 1 && compact(node.declarationList.declarations[0]) === 'SKILL_FILE_EDIT_REPOSITORY=Symbol("SkillFileEditRepository")') continue;
    errors.push("unreviewed use-case runtime export");
  }
  const auth = functions.find(node => node.name?.text === "authorize");
  if (!auth || digest(auth.getText()) !== "468af92170ef84abb9561e849aa1ace6718437f14502868627a4da474e6d84dc") errors.push("identity-backed administrator authorization changed");
  for (const name of ["getSkillFileSnapshot", "saveSkillFiles"]) {
    const fn = functions.find(node => node.name?.text === name);
    if (compact(fn?.body?.statements[0]) !== "awaitauthorize(input,deps);") errors.push(`${name} must authorize before data access`);
  }
  return errors;
}
