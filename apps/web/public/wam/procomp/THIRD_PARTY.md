# Pro Compressor 0.1.0

Original feed-forward compressor, detector, gain computer and editor: Creation Studio,
Apache-2.0. No compressor implementation from compressors.lib is used or copied.

The compiled DSP uses Faust stdlib helpers from @grame/faustwasm 0.18.5.
`descriptor.json` records the complete function/dependency closure, declaration
locations and licence text: effective licence LicenseRef-STK-4.3 (permissive).
The Faust LGPL helpers carry the compiled-code exception. The separate, unmodified
Faust runtime's attribution remains in the existing `_runtime` distribution.
