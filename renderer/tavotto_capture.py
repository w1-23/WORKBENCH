# SPDX-License-Identifier: AGPL-3.0-only
"""Connect Tavotto's capture ledgers to a single isolated Workbench job."""

from contextlib import ExitStack, chdir, nullcontext
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryFile
from typing import NamedTuple
from unittest.mock import patch

from matplotlib import pyplot as plt
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.figure import Figure


MAX_FIGURES = 8


class CapturedFigure(NamedTuple):
    stem: str
    source: str
    figure: Figure


def capture_figures(source: Path, figcapture, script_stem: str, *, init_globals=None) -> list[CapturedFigure]:
    captured: dict[str, Figure] = {}
    path_figures: set[Figure] = set()
    book = figcapture.DropBook()
    shown = figcapture.ShownFigures(MAX_FIGURES, book=book)
    buffers = figcapture.BufferSaves(MAX_FIGURES, book=book)
    pdf_pages = figcapture.PdfPagesLedger()
    original_savefig = Figure.savefig
    original_pdf_file = PdfPages._ensure_file
    overflow = False

    with ExitStack() as stack:
        def capture_savefig(figure, fname, *args, **kwargs):
            nonlocal overflow
            if figcapture.savefig_targets_path(fname):
                if figure not in path_figures:
                    if len(captured) >= MAX_FIGURES:
                        overflow = True
                        return None
                    base = figcapture.savefig_stem(fname) or script_stem
                    stem, = figcapture.fallback_stems(captured, base, 1)
                    captured[stem] = figure
                    path_figures.add(figure)
                    buffers.claim(figure)
                return None

            result = original_savefig(figure, fname, *args, **kwargs)
            if figcapture.is_pdf_pages(fname):
                pdf_pages.note(fname, figure)
            else:
                buffers.note(figure)
            return result

        def capture_show(*_args, **_kwargs):
            shown.note(plt, captured)

        def private_pdf_file(pdf):
            if pdf._file is None and figcapture.savefig_targets_path(pdf._filename):
                # Keep the original name for Tavotto's page stems. Named PDF
                # output must work with the source project mounted read-only.
                stream = stack.enter_context(TemporaryFile())
                with patch.object(pdf, "_filename", stream):
                    return original_pdf_file(pdf)
            return original_pdf_file(pdf)

        stack.enter_context(patch.object(Figure, "savefig", capture_savefig))
        stack.enter_context(patch.object(PdfPages, "_ensure_file", private_pdf_file))
        stack.enter_context(patch.object(plt, "show", capture_show))
        stack.enter_context(patch.object(sys, "argv", [str(source)]))
        stack.enter_context(patch.object(sys, "path", [str(source.parent), *sys.path]))
        stack.enter_context(chdir(source.parent) if source.parent == Path("/inputs/project") else nullcontext())
        namespace = {}
        try:
            namespace = runpy.run_path(str(source), run_name="__main__", init_globals=init_globals)
        except SystemExit as exc:
            if exc.code not in (None, 0):
                raise ValueError(f"source exited with status {exc.code}") from exc

    pdf_sources = {}
    figcapture.adopt_pdf_pages(captured, pdf_sources, pdf_pages, script_stem)
    buffer_calls = {}
    _, dropped = figcapture.collect_pyplot_figures(
        captured, script_stem, plt, limit=MAX_FIGURES, shown=shown, buffers=buffers,
        savefig_calls=buffer_calls,
    )
    script_figures = {}
    if not captured:
        script_figures = dict.fromkeys(value for value in namespace.values() if isinstance(value, Figure))
        if len(script_figures) <= MAX_FIGURES:
            stems = figcapture.fallback_stems(captured, script_stem, len(script_figures))
            captured.update(zip(stems, script_figures))
    if overflow or dropped or pdf_pages.omitted or not 1 <= len(captured) <= MAX_FIGURES:
        raise ValueError(f"source must create one to {MAX_FIGURES} Matplotlib Figures")

    result = []
    for stem, figure in captured.items():
        if figure in path_figures:
            kind = "savefig"
        elif stem in pdf_sources:
            kind = "pdf_pages"
        elif stem in buffer_calls:
            kind = "buffer"
        elif figure in shown.kept:
            kind = "shown"
        else:
            kind = "script" if figure in script_figures else "pyplot"
        result.append(CapturedFigure(stem.encode("utf-8", errors="replace").decode("utf-8")[:240], kind, figure))
    return result
