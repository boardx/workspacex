import Cocoa
import WebKit
import PDFKit

enum ExportFormat: String {
    case a4Landscape = "a4-landscape"
    case a4Portrait = "a4-portrait"
    case a1Landscape = "a1-landscape"

    /// Offscreen WKWebView viewport size in CSS pixels (96 DPI).
    var viewportSize: CGSize {
        switch self {
        case .a4Landscape:
            return CGSize(width: 1122, height: 794)
        case .a4Portrait:
            return CGSize(width: 794, height: 1122)
        case .a1Landscape:
            return CGSize(width: 1684, height: 1190)
        }
    }

    /// Target PDF page size in points (72 DPI).
    var targetPageSize: CGSize {
        switch self {
        case .a4Landscape:
            return CGSize(width: 841.89, height: 595.28)
        case .a4Portrait:
            return CGSize(width: 595.28, height: 841.89)
        case .a1Landscape:
            return CGSize(width: 1190.55, height: 841.89)
        }
    }

    /// Whether multi-page content should be split into standard portrait pages
    /// rather than scaled to a single landscape sheet.
    var isPaginatedPortrait: Bool {
        self == .a4Portrait
    }
}

struct CLIOptions {
    let inputPath: String
    let outputPath: String
    let baseURL: URL?
    let format: ExportFormat
}

func printStderr(_ message: String) {
    FileHandle.standardError.write(Data((message + "\n").utf8))
}

func printUsage() {
    printStderr("""
    Usage: aidt-pdf --in <html_path> --out <pdf_path> [--base-url <url>] [--format a4-landscape|a4-portrait|a1-landscape]
    """)
}

func parseArguments() -> CLIOptions? {
    let args = Array(CommandLine.arguments.dropFirst())
    var inputPath: String?
    var outputPath: String?
    var baseURLString: String?
    var formatString = ExportFormat.a4Landscape.rawValue

    var i = 0
    while i < args.count {
        let arg = args[i]
        switch arg {
        case "--in":
            guard i + 1 < args.count else {
                printStderr("Error: --in requires a path argument")
                return nil
            }
            inputPath = args[i + 1]
            i += 2
        case "--out":
            guard i + 1 < args.count else {
                printStderr("Error: --out requires a path argument")
                return nil
            }
            outputPath = args[i + 1]
            i += 2
        case "--base-url":
            guard i + 1 < args.count else {
                printStderr("Error: --base-url requires a URL argument")
                return nil
            }
            baseURLString = args[i + 1]
            i += 2
        case "--format":
            guard i + 1 < args.count else {
                printStderr("Error: --format requires a value (a4-landscape|a4-portrait|a1-landscape)")
                return nil
            }
            formatString = args[i + 1]
            i += 2
        case "-h", "--help":
            printUsage()
            exit(0)
        default:
            printStderr("Error: Unknown argument: \(arg)")
            return nil
        }
    }

    guard let inPath = inputPath, !inPath.isEmpty else {
        printStderr("Error: Missing required argument --in <html_path>")
        return nil
    }
    guard let outPath = outputPath, !outPath.isEmpty else {
        printStderr("Error: Missing required argument --out <pdf_path>")
        return nil
    }
    guard let format = ExportFormat(rawValue: formatString) else {
        printStderr("Error: Invalid --format '\(formatString)'. Expected: a4-landscape, a4-portrait, or a1-landscape")
        return nil
    }

    let baseURL: URL?
    if let raw = baseURLString, !raw.isEmpty {
        guard let parsed = URL(string: raw) else {
            printStderr("Error: Invalid --base-url '\(raw)'")
            return nil
        }
        baseURL = parsed
    } else {
        baseURL = URL(fileURLWithPath: inPath).deletingLastPathComponent()
    }

    return CLIOptions(
        inputPath: inPath,
        outputPath: outPath,
        baseURL: baseURL,
        format: format
    )
}

/// Scales or paginates raw WKWebView PDF data so that:
/// - Landscape formats fit cleanly onto the target PDF page dimensions (e.g. 841.89x595.28 pt for A4 landscape,
///   1190.55x841.89 pt for A1 landscape) without clipping.
/// - Portrait format scales width to A4 (595.28 pt) and preserves full multi-page content across A4 pages
///   (841.89 pt tall each) without clipping.
struct ArticleSlice {
    let topRatio: CGFloat
    let heightRatio: CGFloat
}

func normalizePDFData(_ rawData: Data, format: ExportFormat, articleSlices: [ArticleSlice] = []) -> Data? {
    guard let provider = CGDataProvider(data: rawData as CFData),
          let cgDoc = CGPDFDocument(provider),
          cgDoc.numberOfPages >= 1,
          let firstPage = cgDoc.page(at: 1) else {
        return nil
    }

    let srcBox = firstPage.getBoxRect(.mediaBox)
    guard srcBox.width > 0, srcBox.height > 0 else {
        return nil
    }

    let targetSize = format.targetPageSize
    let outData = NSMutableData()
    guard let consumer = CGDataConsumer(data: outData as CFMutableData) else {
        return nil
    }

    if articleSlices.count >= 2 {
        // Strict 1-card-per-page pagination for multi-card exports (Persona Cards, Discovery Cards, etc.)
        var mediaBox = CGRect(origin: .zero, size: targetSize)
        guard let ctx = CGContext(consumer: consumer, mediaBox: &mediaBox, nil) else {
            return nil
        }

        for slice in articleSlices {
            let sliceH = max(1.0, srcBox.height * slice.heightRatio)
            let sliceY = srcBox.origin.y + srcBox.height * (1.0 - slice.topRatio - slice.heightRatio)

            let scaleX = targetSize.width / srcBox.width
            let scaleY = targetSize.height / sliceH
            let scale = min(scaleX, scaleY)

            let drawWidth = srcBox.width * scale
            let drawHeight = sliceH * scale
            let xOffset = (targetSize.width - drawWidth) / 2.0
            let yOffset = (targetSize.height - drawHeight) / 2.0
            let clipRect = CGRect(x: xOffset, y: yOffset, width: drawWidth, height: drawHeight)

            ctx.beginPDFPage(nil)
            ctx.setFillColor(NSColor.white.cgColor)
            ctx.fill(mediaBox)

            ctx.saveGState()
            ctx.clip(to: clipRect)
            ctx.translateBy(x: xOffset, y: yOffset)
            ctx.scaleBy(x: scale, y: scale)
            ctx.translateBy(x: -srcBox.origin.x, y: -sliceY)
            ctx.drawPDFPage(firstPage)
            ctx.restoreGState()

            ctx.endPDFPage()
        }
        ctx.closePDF()
        return outData as Data
    }

    if format.isPaginatedPortrait {
        // Leave generous editorial margins on every A4 portrait page (~12mm left/right, ~12.7mm top/bottom)
        let marginX: CGFloat = 34.0
        let marginY: CGFloat = 36.0
        let printableWidth = targetSize.width - marginX * 2.0
        let printableHeight = targetSize.height - marginY * 2.0
        let printableRect = CGRect(x: marginX, y: marginY, width: printableWidth, height: printableHeight)

        let scale = printableWidth / srcBox.width
        let scaledTotalHeight = srcBox.height * scale
        // Guard only against sub-pixel floating-point rounding slivers (<0.5pt) so trailing text is never clipped
        let pageCount = max(1, Int(ceil((scaledTotalHeight - 0.5) / printableHeight)))

        var mediaBox = CGRect(origin: .zero, size: targetSize)
        guard let ctx = CGContext(consumer: consumer, mediaBox: &mediaBox, nil) else {
            return nil
        }

        for pageIndex in 0..<pageCount {
            ctx.beginPDFPage(nil)
            ctx.setFillColor(NSColor.white.cgColor)
            ctx.fill(mediaBox)

            ctx.saveGState()
            ctx.clip(to: printableRect)
            // PDF coordinate system has origin at bottom-left.
            // Align top of each vertical slice with the top of printableRect (marginY + printableHeight).
            let yOffset = marginY + CGFloat(pageIndex + 1) * printableHeight - scaledTotalHeight
            ctx.translateBy(x: marginX, y: yOffset)
            ctx.scaleBy(x: scale, y: scale)
            ctx.translateBy(x: -srcBox.origin.x, y: -srcBox.origin.y)
            ctx.drawPDFPage(firstPage)
            ctx.restoreGState()

            // Add subtle editorial page number footer on multi-page reports (never on 1-page cards)
            if pageCount > 1 && pageIndex > 0 {
                let pageLabel = "第 \(pageIndex + 1) / \(pageCount) 页" as NSString
                let attrs: [NSAttributedString.Key: Any] = [
                    .font: NSFont.systemFont(ofSize: 8.5, weight: .medium),
                    .foregroundColor: NSColor(white: 0.48, alpha: 1.0)
                ]
                let textSize = pageLabel.size(withAttributes: attrs)
                let tx = (targetSize.width - textSize.width) / 2.0
                let ty: CGFloat = 15.0
                NSGraphicsContext.saveGraphicsState()
                let nsCtx = NSGraphicsContext(cgContext: ctx, flipped: false)
                NSGraphicsContext.current = nsCtx
                pageLabel.draw(at: NSPoint(x: tx, y: ty), withAttributes: attrs)
                NSGraphicsContext.restoreGraphicsState()
            }

            ctx.endPDFPage()
        }
        ctx.closePDF()
        return outData as Data
    } else {
        // Single-sheet landscape (or multi-page if content is significantly taller than viewport)
        let scaleX = targetSize.width / srcBox.width
        let scaleY = targetSize.height / srcBox.height
        let scale = min(scaleX, scaleY)

        let drawWidth = srcBox.width * scale
        let drawHeight = srcBox.height * scale
        let xOffset = (targetSize.width - drawWidth) / 2.0
        let yOffset = (targetSize.height - drawHeight) / 2.0

        var mediaBox = CGRect(origin: .zero, size: targetSize)
        guard let ctx = CGContext(consumer: consumer, mediaBox: &mediaBox, nil) else {
            return nil
        }

        ctx.beginPDFPage(nil)
        ctx.setFillColor(NSColor.white.cgColor)
        ctx.fill(mediaBox)

        ctx.saveGState()
        ctx.translateBy(x: xOffset, y: yOffset)
        ctx.scaleBy(x: scale, y: scale)
        ctx.translateBy(x: -srcBox.origin.x, y: -srcBox.origin.y)
        ctx.drawPDFPage(firstPage)
        ctx.restoreGState()

        ctx.endPDFPage()
        ctx.closePDF()
        return outData as Data
    }
}

final class PDFExporterDelegate: NSObject, WKNavigationDelegate {
    private let options: CLIOptions
    private var window: NSWindow?
    private var webView: WKWebView?
    private var hasFinished = false

    init(options: CLIOptions) {
        self.options = options
        super.init()
    }

    func start() {
        let htmlContent: String
        do {
            htmlContent = try String(contentsOfFile: options.inputPath, encoding: .utf8)
        } catch {
            fail("Failed to read HTML file '\(options.inputPath)': \(error.localizedDescription)")
            return
        }

        let size = options.format.viewportSize
        let frame = NSRect(origin: .zero, size: size)

        let config = WKWebViewConfiguration()
        config.suppressesIncrementalRendering = false

        let wv = WKWebView(frame: frame, configuration: config)
        wv.navigationDelegate = self

        let win = NSWindow(
            contentRect: frame,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        win.contentView = wv
        win.orderOut(nil)

        self.window = win
        self.webView = wv

        // Global safety timeout (30 seconds)
        DispatchQueue.main.asyncAfter(deadline: .now() + 30.0) { [weak self] in
            guard let self = self, !self.hasFinished else { return }
            self.fail("Timed out waiting for HTML rendering / PDF export")
        }

        wv.loadHTMLString(htmlContent, baseURL: options.baseURL)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        waitForAssetsAndExport(webView: webView, attemptsRemaining: 20)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        fail("WebView navigation failed: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        fail("WebView provisional navigation failed: \(error.localizedDescription)")
    }

    private func waitForAssetsAndExport(webView: WKWebView, attemptsRemaining: Int) {
        guard !hasFinished else { return }

        let checkJS = """
        (function() {
            var imgs = Array.from(document.images || []);
            var allLoaded = imgs.every(function(img) { return img.complete; });
            var fontsReady = document.fonts ? (document.fonts.status === 'loaded') : true;
            return allLoaded && fontsReady;
        })();
        """

        webView.evaluateJavaScript(checkJS) { [weak self] result, _ in
            guard let self = self, !self.hasFinished else { return }
            let ready = (result as? Bool) ?? true
            if ready || attemptsRemaining <= 0 {
                // Brief settle delay (250ms) so layout & paint finalize
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
                    self?.exportPDF(webView: webView)
                }
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
                    self?.waitForAssetsAndExport(webView: webView, attemptsRemaining: attemptsRemaining - 1)
                }
            }
        }
    }

    private func exportPDF(webView: WKWebView) {
        guard !hasFinished else { return }

        if options.format.isPaginatedPortrait {
            // Smart DOM pagination: align atomic cards/sections/images to exact A4 portrait
            // slice boundaries so WKWebView.createPDF never chops a card or image in half!
            let targetSize = options.format.targetPageSize
            let printableW = targetSize.width - 68.0
            let printableH = targetSize.height - 72.0
            let vpW = options.format.viewportSize.width
            let cssPageH = vpW * printableH / printableW

            let paginateJS = """
            (function() {
                var visibleArts = Array.from(document.querySelectorAll('article')).filter(function(el) {
                    return el.getBoundingClientRect().height > 1;
                });
                if (visibleArts.length >= 2) return true;
                var pageH = \(String(format: "%.2f", cssPageH));
                // Eliminate extra body top/bottom padding so CSS y=0 aligns exactly with PDF page 0
                document.body.style.paddingTop = '0px';
                document.body.style.paddingBottom = '0px';
                var docH = document.documentElement.scrollHeight || document.body.scrollHeight || 0;
                if (docH <= pageH + 10) return true;

                // 1. If there is a cover page (.rep-cover), align it cleanly to Page 1 so Chapter 1 starts at exact y = pageH
                var cover = document.querySelector('.rep-cover');
                if (cover) {
                    var cRect = cover.getBoundingClientRect();
                    var cBottom = cRect.bottom + window.scrollY;
                    if (cBottom < pageH) {
                        var nextEl = cover.nextElementSibling;
                        if (nextEl) {
                            var pad = Math.ceil(pageH - cBottom);
                            nextEl.style.marginTop = (parseFloat(getComputedStyle(nextEl).marginTop || '0') + pad) + 'px';
                        }
                    }
                }

                // 2. Break 2-column storyboard/photo grids into paired row wrappers so rows never split mid-image
                //    and individual CSS Grid cells never get mismatched marginTop.
                var grids = Array.from(document.querySelectorAll('.rep-sb-grid, .rep-photo-grid'));
                for (var gi = 0; gi < grids.length; gi++) {
                    var g = grids[gi];
                    var kids = Array.from(g.children);
                    if (!kids.length) continue;
                    var cols = g.classList.contains('rep-photo-grid') ? 3 : 2;
                    var frag = document.createDocumentFragment();
                    for (var k = 0; k < kids.length; k += cols) {
                        var row = document.createElement('div');
                        row.className = 'rep-pdf-grid-row';
                        row.style.display = 'grid';
                        row.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
                        row.style.gap = getComputedStyle(g).gap || '12px';
                        row.style.marginBottom = '12px';
                        for (var c = 0; c < cols && (k + c) < kids.length; c++) {
                            row.appendChild(kids[k + c]);
                        }
                        frag.appendChild(row);
                    }
                    g.style.display = 'block';
                    g.innerHTML = '';
                    g.appendChild(frag);
                }

                // 3. Single strict top-to-bottom pagination pass (honoring .break-before IN ORDER so subsequent pages never drift!)
                var sel = '.break-before, .rep-sec-head, .rep-spotlight, .rep-quote, .rep-proto-hero, .rep-sb-head, .rep-pdf-grid-row, .rep-fg-grid, .rep-fg, .rep-vote-list, .rep-md-card, .rep-md-body h2, .rep-md-body h3, .rep-md-body p';
                // reportBuilder renders Markdown inside .rep-narrative. WKWebView.createPDF
                // captures one tall sheet, so print-only break-inside rules do not apply.
                var narrativeHeading = '.rep-narrative :is(h1, h2, h3, h4, h5, h6)';
                sel += ', ' + narrativeHeading + ', .rep-narrative :is(p, li)';
                var els = Array.from(document.querySelectorAll(sel));
                for (var i = 0; i < els.length; i++) {
                    var el = els[i];
                    var r = el.getBoundingClientRect();
                    if (!r || r.height <= 0) continue;
                    var top = r.top + window.scrollY;
                    var bottom = r.bottom + window.scrollY;

                    if (el.classList.contains('break-before')) {
                        var mod = top % pageH;
                        if (mod > 24 && mod < pageH - 4) {
                            var bPad = Math.ceil(pageH - mod);
                            var curMtB = parseFloat(getComputedStyle(el).marginTop || '0') || 0;
                            el.style.marginTop = (curMtB + bPad) + 'px';
                        }
                        continue;
                    }

                    if (r.height > pageH * 0.88) continue;

                    // Keep section header attached to its immediately following content block
                    var gridHeading = el.classList.contains('rep-sb-head');
                    var nextBlock = gridHeading ? el.nextElementSibling?.firstElementChild : el.nextElementSibling;
                    if ((gridHeading || el.classList.contains('rep-sec-head') || el.matches(narrativeHeading)) && nextBlock) {
                        var nr = nextBlock.getBoundingClientRect();
                        if (nr && nr.height > 0 && (r.height + nr.height) < pageH * 0.82) {
                            bottom = Math.max(bottom, nr.bottom + window.scrollY);
                        }
                    }

                    var startPage = Math.floor((top + 2) / pageH);
                    var endPage = Math.floor((bottom - 2) / pageH);
                    if (endPage > startPage) {
                        var targetTop = (startPage + 1) * pageH;
                        var delta = Math.ceil(targetTop - top);
                        if (delta > 0 && delta < pageH) {
                            var curMt = parseFloat(getComputedStyle(el).marginTop || '0') || 0;
                            el.style.marginTop = (curMt + delta) + 'px';
                            // Adjacent margins collapse between headings, rows and their containers.
                            if (gridHeading || el.classList.contains('rep-pdf-grid-row') || el.closest('.rep-narrative')) {
                                var shortfall = targetTop - (el.getBoundingClientRect().top + window.scrollY);
                                if (shortfall > 0) {
                                    el.style.marginTop = (curMt + delta + Math.ceil(shortfall)) + 'px';
                                }
                            }
                        }
                    }
                }
                return true;
            })();
            """
            webView.evaluateJavaScript(paginateJS) { [weak self] _, _ in
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak self] in
                    self?.capturePDF(webView: webView)
                }
            }
        } else {
            capturePDF(webView: webView)
        }
    }

    private func capturePDF(webView: WKWebView) {
        guard !hasFinished else { return }

        // Detect multi-card documents (visible <article> count >= 2) so every card prints on its own dedicated page!
        let slicesJS = """
        (function() {
            var arts = Array.from(document.querySelectorAll('article')).filter(function(el) {
                return el.getBoundingClientRect().height > 1;
            });
            if (arts.length < 2) return [];
            var totalH = Math.max(1, document.documentElement.scrollHeight || document.body.scrollHeight || 1);
            return arts.map(function(el) {
                var r = el.getBoundingClientRect();
                return [
                    Math.max(0, (r.top + window.scrollY) / totalH),
                    Math.max(0.0005, r.height / totalH)
                ];
            });
        })();
        """

        webView.evaluateJavaScript(slicesJS) { [weak self] jsRes, _ in
            guard let self = self, !self.hasFinished else { return }
            var slices: [ArticleSlice] = []
            if let arr = jsRes as? [[Any]] {
                for pair in arr where pair.count == 2 {
                    if let t = (pair[0] as? NSNumber)?.doubleValue,
                       let h = (pair[1] as? NSNumber)?.doubleValue,
                       h > 0.0001 {
                        slices.append(ArticleSlice(topRatio: CGFloat(t), heightRatio: CGFloat(h)))
                    }
                }
            }

            // Omit rect (leave nil) so WKWebView captures full scrollable content without clipping.
            let pdfConfig = WKPDFConfiguration()
            webView.createPDF(configuration: pdfConfig) { [weak self] result in
                guard let self = self, !self.hasFinished else { return }
                switch result {
                case .failure(let error):
                    self.fail("WKWebView.createPDF failed: \(error.localizedDescription)")
                case .success(let rawPDFData):
                    let finalData = normalizePDFData(rawPDFData, format: self.options.format, articleSlices: slices) ?? rawPDFData
                    let outURL = URL(fileURLWithPath: self.options.outputPath)
                    do {
                        let parentDir = outURL.deletingLastPathComponent()
                        try FileManager.default.createDirectory(at: parentDir, withIntermediateDirectories: true)
                        try finalData.write(to: outURL, options: .atomic)
                        self.hasFinished = true
                        exit(0)
                    } catch {
                        self.fail("Failed to write PDF to '\(self.options.outputPath)': \(error.localizedDescription)")
                    }
                }
            }
        }
    }

    private func fail(_ message: String) {
        guard !hasFinished else { return }
        hasFinished = true
        printStderr("Error: \(message)")
        exit(1)
    }
}

guard let options = parseArguments() else {
    printUsage()
    exit(2)
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

let exporter = PDFExporterDelegate(options: options)
exporter.start()

app.run()
