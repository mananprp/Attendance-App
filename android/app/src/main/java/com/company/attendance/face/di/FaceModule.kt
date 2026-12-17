package com.company.attendance.face.di

import android.content.Context
import com.company.attendance.core.interfaces.FaceVerifier
import com.company.attendance.face.verifier.FaceVerifierImpl
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object FaceModule {

    @Provides
    @Singleton
    fun provideFaceVerifier(
        @ApplicationContext context: Context
    ): FaceVerifier {
        return FaceVerifierImpl(context = context)
    }
}
