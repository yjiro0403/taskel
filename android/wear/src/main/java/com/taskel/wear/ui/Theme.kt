package com.taskel.wear.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.wear.compose.material3.MaterialTheme

/** 実施中（緑）・超過（赤）・完了（薄）の共通色 */
object TaskelColors {
    val running = Color(0xFF34D399)
    val overrun = Color(0xFFF87171)
    val dim = Color(0xFF9CA3AF)
}

@Composable
fun TaskelTheme(content: @Composable () -> Unit) {
    MaterialTheme(content = content)
}
