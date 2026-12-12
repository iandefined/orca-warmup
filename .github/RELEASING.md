# Publish Warmup

Orca installs the newest stable version tag of `iandefined/orca-warmup`. It reads the tag's root as a plugin folder. The release tag points to a built snapshot with the source commit as its parent. The `main` branch keeps the development source.

1. Update the manifest, package and Codex App Server client versions together. Update the README if the release changes platform support. Run the checks in the README and commit the source.
2. From a clean checkout on Windows, run `pwsh -File .github/prepare-release.ps1`. This builds the package for all platforms, including the launcher needed on Windows, validates it, and prints the package commit SHA and staged folder. It does not move the checked-out branch, tag or push.
3. Tag the **package SHA** with an annotated `vX.Y.Z` tag. Push `main` and the tag together, then run the README's unversioned install in an isolated Orca profile with provider fixtures. Check that the status bar opens the Git-installed copy, including with a folder copy present.
4. Publish the GitHub release with `gh release create vX.Y.Z --verify-tag --title vX.Y.Z`. The tag already contains the runtime files, including the Windows launcher. Keep the Community catalog listing separate. Its current rules exclude the compiled launcher.

Keep published tags immutable. Publish a new patch if a tagged package needs a correction.
