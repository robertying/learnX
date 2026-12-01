package io.robertying.learnx.updater

import androidx.core.content.FileProvider

/**
 * Shares the downloaded APK (under Caches, `services/update`) with the system installer. Its own class, since the
 * manifest merger tells providers apart by name.
 */
class UpdateFileProvider : FileProvider(R.xml.updater_files)
